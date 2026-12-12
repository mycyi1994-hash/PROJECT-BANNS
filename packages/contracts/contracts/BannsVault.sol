// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice What the vault needs from a trading venue (or an adapter in front of one).
interface IBannsVenue {
    /// @dev Pull up to `margin` of the vault's token, which the vault has approved, and open the position.
    function open(bytes32 id, uint256 margin, uint16 leverage, bytes calldata data) external;

    /// @dev Close the position and send whatever is left of it back to the vault.
    function close(bytes32 id) external;
}

/// @title BannsVault
/// @notice A user's stablecoin wallet for their AI agent. The agent holds a hot key
///         that can spend in exactly two ways:
///
///         1. Autonomous lane: small payments to merchants the owner allowlisted,
///            capped per payment and per day. This is pocket money: no approval needed.
///         2. Mandate lane: anything else needs a *bann*, an EIP-712 message signed by
///            the owner that fixes the payee, the maximum amount and a time window, and
///            commits to the full off-chain intent (including a post-quantum signature)
///            through `intentHash`. Each bann is single-use and revocable.
///
///         A hijacked model or a stolen agent key can therefore never spend more than
///         the remaining daily pocket money. The owner can be an EOA or an ERC-1271
///         smart account (e.g. a passkey wallet), so approvals can come from Face ID.
///
///         3. Order gate: the agent can open positions only at venues the owner allowlisted,
///            and only inside the owner's trading rules: a pause after a losing trade, a
///            leverage cap, a margin cap, quiet hours and a daily loss limit. The vault
///            measures each loss itself, from what the venue sends back. Tightening a rule
///            is instant; loosening one waits `RULE_DELAY`, so a rule set with a clear head
///            still holds two minutes after a loss.
/// @dev    packages/core/src/vault.ts mirrors this contract; the differential test vectors
///         in packages/core/test/vectors keep the two in lock-step.
contract BannsVault is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Bann {
        bytes32 id;
        address payee;
        uint256 maxAmount;
        uint64 validAfter;
        uint64 validUntil;
        bytes32 intentHash;
    }

    /// @notice The owner's trading rules. Zero switches a rule off.
    struct Rules {
        uint32 cooldown; // seconds new orders are refused after a trade closes at a loss
        uint16 maxLeverage;
        uint16 quietStart; // minutes into the UTC day; equal to quietEnd means no quiet hours
        uint16 quietEnd;
        uint256 maxMargin; // per order
        uint256 dailyLoss; // realised loss per UTC day after which new orders are refused
    }

    struct Order {
        address venue;
        uint256 margin;
        bool open;
    }

    /// @notice How long a looser set of rules waits before it can take effect.
    uint64 public constant RULE_DELAY = 1 days;

    bytes32 public constant BANN_TYPEHASH =
        keccak256("Bann(bytes32 id,address payee,uint256 maxAmount,uint64 validAfter,uint64 validUntil,bytes32 intentHash)");

    IERC20 public immutable token;
    address public owner;
    address public agent;
    uint256 public perTxLimit;
    uint256 public dailyLimit;
    bool public paused;
    uint256 public dayIndex;
    uint256 public spentToday;

    mapping(address => bool) public isMerchant;
    mapping(bytes32 => bool) public used;
    mapping(bytes32 => bool) public revoked;

    Rules public rules;
    Rules public pendingRules;
    uint64 public pendingRulesAt;
    uint64 public cooldownUntil;
    uint256 public lossToday;
    mapping(address => bool) public isVenue;
    mapping(bytes32 => Order) public orders;

    event AutonomousSpend(address indexed payee, uint256 amount, bytes32 intentHash);
    event BannExecuted(bytes32 indexed id, address indexed payee, uint256 amount, bytes32 intentHash);
    event BannRevoked(bytes32 indexed id);
    event PolicyUpdated(uint256 perTxLimit, uint256 dailyLimit);
    event MerchantSet(address indexed merchant, bool allowed);
    event PausedSet(bool paused);
    event AgentSet(address indexed agent);
    event OwnerSet(address indexed owner);
    event AuditAnchored(bytes32 indexed root, uint64 seq);
    event Withdrawn(address indexed to, uint256 amount);
    event VenueSet(address indexed venue, bool allowed);
    event RulesSet(Rules rules);
    event RulesQueued(Rules rules, uint64 effectiveAt);
    event RulesCancelled();
    event OrderOpened(bytes32 indexed id, address indexed venue, uint256 margin, uint16 leverage);
    event OrderClosed(bytes32 indexed id, uint256 returned, uint256 loss);

    error NotOwner();
    error NotAgent();
    error Paused();
    error PayeeNotAllowed();
    error OverTxLimit();
    error OverDailyLimit();
    error BannNotYetValid();
    error BannExpired();
    error BannIsRevoked();
    error BannUsed();
    error BadSignature();
    error OverBannLimit();
    error InsufficientBalance();
    error ZeroAddress();
    error VenueNotAllowed();
    error OrderExists();
    error OrderNotOpen();
    error CooldownActive();
    error QuietHours();
    error OverLeverage();
    error OverMargin();
    error OverDailyLoss();
    error BadRules();
    error NoPendingRules();
    error RulesLocked();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyAgent() {
        if (msg.sender != agent) revert NotAgent();
        _;
    }

    constructor(IERC20 token_, address owner_, address agent_, uint256 perTxLimit_, uint256 dailyLimit_)
        EIP712("BannsVault", "1")
    {
        if (address(token_) == address(0) || owner_ == address(0) || agent_ == address(0)) revert ZeroAddress();
        token = token_;
        owner = owner_;
        agent = agent_;
        perTxLimit = perTxLimit_;
        dailyLimit = dailyLimit_;
        dayIndex = block.timestamp / 1 days;
    }

    // ---------------------------------------------------------------- agent

    /// @notice Pocket-money payment to an allowlisted merchant, within per-tx and daily limits.
    function spendAutonomous(address payee, uint256 amount, bytes32 intentHash) external onlyAgent {
        if (paused) revert Paused();
        if (!isMerchant[payee]) revert PayeeNotAllowed();
        if (amount > perTxLimit) revert OverTxLimit();
        _rollDay();
        if (spentToday + amount > dailyLimit) revert OverDailyLimit();
        if (amount > token.balanceOf(address(this))) revert InsufficientBalance();
        spentToday += amount;
        token.safeTransfer(payee, amount);
        emit AutonomousSpend(payee, amount, intentHash);
    }

    /// @notice Payment authorised by an owner-signed bann. Single use, payee-bound, capped, time-boxed.
    function spendWithBann(Bann calldata b, bytes calldata ownerSig, uint256 amount) external onlyAgent {
        if (paused) revert Paused();
        if (block.timestamp < b.validAfter) revert BannNotYetValid();
        if (block.timestamp > b.validUntil) revert BannExpired();
        if (revoked[b.id]) revert BannIsRevoked();
        if (used[b.id]) revert BannUsed();
        if (!SignatureChecker.isValidSignatureNow(owner, bannDigest(b), ownerSig)) revert BadSignature();
        if (amount > b.maxAmount) revert OverBannLimit();
        if (amount > token.balanceOf(address(this))) revert InsufficientBalance();
        used[b.id] = true;
        token.safeTransfer(b.payee, amount);
        emit BannExecuted(b.id, b.payee, amount, b.intentHash);
    }

    /// @notice Open a position at an allowlisted venue, inside the owner's trading rules.
    function openOrder(bytes32 id, address venue, uint256 margin, uint16 leverage, bytes calldata data)
        external
        onlyAgent
        nonReentrant
    {
        if (paused) revert Paused();
        if (!isVenue[venue]) revert VenueNotAllowed();
        if (orders[id].venue != address(0)) revert OrderExists();
        _rollDay();
        Rules memory r = rules;
        if (block.timestamp < cooldownUntil) revert CooldownActive();
        if (_quiet(r)) revert QuietHours();
        if (leverage == 0 || (r.maxLeverage != 0 && leverage > r.maxLeverage)) revert OverLeverage();
        if (r.maxMargin != 0 && margin > r.maxMargin) revert OverMargin();
        if (r.dailyLoss != 0 && lossToday >= r.dailyLoss) revert OverDailyLoss();
        uint256 before = token.balanceOf(address(this));
        if (margin > before) revert InsufficientBalance();

        orders[id] = Order(venue, margin, true);
        token.forceApprove(venue, margin);
        IBannsVenue(venue).open(id, margin, leverage, data);
        token.forceApprove(venue, 0);
        uint256 pulled = before - token.balanceOf(address(this));
        orders[id].margin = pulled;
        emit OrderOpened(id, venue, pulled, leverage);
    }

    /// @notice Close a position. The vault works out the loss from what the venue sends back,
    ///         so nobody can report a losing trade as a winner to dodge the pause.
    /// @dev    Callable by the agent, the owner, or the venue itself (a liquidation). Closing
    ///         reduces risk, so it stays possible while the vault is frozen.
    function closeOrder(bytes32 id) external nonReentrant {
        Order memory o = orders[id];
        if (!o.open) revert OrderNotOpen();
        if (msg.sender != agent && msg.sender != owner && msg.sender != o.venue) revert NotAgent();
        orders[id].open = false;

        uint256 before = token.balanceOf(address(this));
        IBannsVenue(o.venue).close(id);
        uint256 returned = token.balanceOf(address(this)) - before;
        uint256 loss = returned < o.margin ? o.margin - returned : 0;
        if (loss != 0) {
            _rollDay();
            lossToday += loss;
            if (rules.cooldown != 0) cooldownUntil = uint64(block.timestamp) + rules.cooldown;
        }
        emit OrderClosed(id, returned, loss);
    }

    /// @notice Commit the Merkle root of the agent's tamper-evident activity log.
    function anchorAudit(bytes32 root, uint64 seq) external {
        if (msg.sender != agent && msg.sender != owner) revert NotAgent();
        emit AuditAnchored(root, seq);
    }

    // ---------------------------------------------------------------- owner

    function revokeBann(bytes32 id) external onlyOwner {
        revoked[id] = true;
        emit BannRevoked(id);
    }

    function setPolicy(uint256 perTxLimit_, uint256 dailyLimit_) external onlyOwner {
        perTxLimit = perTxLimit_;
        dailyLimit = dailyLimit_;
        emit PolicyUpdated(perTxLimit_, dailyLimit_);
    }

    function setMerchant(address merchant, bool allowed) external onlyOwner {
        isMerchant[merchant] = allowed;
        emit MerchantSet(merchant, allowed);
    }

    function setVenue(address venue, bool allowed) external onlyOwner {
        isVenue[venue] = allowed;
        emit VenueSet(venue, allowed);
    }

    /// @notice Change the trading rules. Rules that are at least as strict as the current ones
    ///         apply at once. Anything looser is queued and can be applied after `RULE_DELAY`.
    function setRules(Rules calldata r) external onlyOwner {
        if (r.quietStart >= 1440 || r.quietEnd >= 1440) revert BadRules();
        if (_tighter(r, rules)) {
            rules = r;
            pendingRulesAt = 0;
            emit RulesSet(r);
        } else {
            pendingRules = r;
            pendingRulesAt = uint64(block.timestamp) + RULE_DELAY;
            emit RulesQueued(r, pendingRulesAt);
        }
    }

    /// @notice Put queued rules into force once their delay has passed. Anyone may call it.
    function applyRules() external {
        if (pendingRulesAt == 0) revert NoPendingRules();
        if (block.timestamp < pendingRulesAt) revert RulesLocked();
        rules = pendingRules;
        pendingRulesAt = 0;
        emit RulesSet(rules);
    }

    function cancelRules() external onlyOwner {
        if (pendingRulesAt == 0) revert NoPendingRules();
        pendingRulesAt = 0;
        emit RulesCancelled();
    }

    /// @notice Emergency stop: freezes spending and new orders until unpaused.
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    /// @notice Rotate the agent key (e.g. after an enclave upgrade or a suspected leak).
    function setAgent(address agent_) external onlyOwner {
        if (agent_ == address(0)) revert ZeroAddress();
        agent = agent_;
        emit AgentSet(agent_);
    }

    function setOwner(address owner_) external onlyOwner {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
        emit OwnerSet(owner_);
    }

    function withdraw(address to, uint256 amount) external onlyOwner {
        token.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }

    // ---------------------------------------------------------------- views

    function bannDigest(Bann calldata b) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(BANN_TYPEHASH, b.id, b.payee, b.maxAmount, b.validAfter, b.validUntil, b.intentHash))
        );
    }

    function remainingToday() external view returns (uint256) {
        uint256 spent = block.timestamp / 1 days == dayIndex ? spentToday : 0;
        return dailyLimit > spent ? dailyLimit - spent : 0;
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function _rollDay() private {
        uint256 d = block.timestamp / 1 days;
        if (d != dayIndex) {
            dayIndex = d;
            spentToday = 0;
            lossToday = 0;
        }
    }

    function _quiet(Rules memory r) private view returns (bool) {
        if (r.quietStart == r.quietEnd) return false;
        uint256 m = (block.timestamp % 1 days) / 60;
        return r.quietStart < r.quietEnd ? (m >= r.quietStart && m < r.quietEnd) : (m >= r.quietStart || m < r.quietEnd);
    }

    /// @dev True when `n` is at least as strict as `o` on every rule.
    function _tighter(Rules calldata n, Rules memory o) private pure returns (bool) {
        bool quietKept = o.quietStart == o.quietEnd || (n.quietStart == o.quietStart && n.quietEnd == o.quietEnd);
        return n.cooldown >= o.cooldown && quietKept && _capKept(n.maxLeverage, o.maxLeverage)
            && _capKept(n.maxMargin, o.maxMargin) && _capKept(n.dailyLoss, o.dailyLoss);
    }

    /// @dev A cap is kept when there was none, or the new one is set and no higher.
    function _capKept(uint256 n, uint256 o) private pure returns (bool) {
        return o == 0 || (n != 0 && n <= o);
    }
}
