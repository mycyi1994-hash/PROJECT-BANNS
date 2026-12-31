// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice What the vault needs from a trading venue (or an adapter in front of one).
interface IBannsVenue {
    /// @dev Pull up to `margin` of the vault's token, which the vault has approved, and open the position.
    ///      Every argument is typed and comes from the vault: there is no free-form calldata, and no
    ///      recipient to name. `limit` is the worst price the agent accepts, in the venue's own units.
    ///      `maxSlippageBps` is the owner's rule, not the agent's choice: how far the price the venue
    ///      gets may be from the venue's reference price, in basis points. Zero means no such rule.
    function open(bytes32 id, bytes32 market, bool long, uint256 margin, uint16 leverage, uint256 limit, uint16 maxSlippageBps)
        external;

    /// @dev Close the position and send whatever is left of it back to the vault.
    function close(bytes32 id, uint16 maxSlippageBps) external;
}

/// @notice A Chainlink-style price feed: the token's price in dollars.
interface IBannsPriceFeed {
    function decimals() external view returns (uint8);

    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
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
///            leverage cap, a margin cap, quiet hours, a daily loss limit and a slippage cap. The vault
///            measures each loss itself, from what the venue sends back. On a spot market the owner
///            gave a price feed for, the bought token comes to the vault, so the vault also measures
///            every fill itself and holds it to the slippage cap, whatever the venue does; the agent
///            cannot trade a spot market at all while the slippage rule is off. The margin cap covers
///            every open order together, and at most `MAX_OPEN_ORDERS` can be open at once. Tightening a
///            rule is instant; loosening one waits a day, or the withdrawal delay if that is longer, so a
///            rule set with a clear head still holds right after a loss.
///
///         The same holds for money leaving. Raising a spending limit waits; lowering one is
///         instant. The owner can set a withdrawal delay, and while it is set the owner key
///         alone cannot move more than the daily pocket money out in less than that delay:
///         a new agent, a new venue or market, looser rules and rescued tokens all wait for it.
///
///         The agent can send any of its calls through `attempt`, which records a refusal as
///         an event instead of reverting, so what the vault stopped can be counted on-chain.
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
        uint256 maxMargin; // margin of all open orders together
        uint256 dailyLoss; // realised loss per UTC day after which new orders are refused
        uint16 maxSlippageBps; // how far a fill may be from the reference price: the vault checks spot fills, a venue its own
    }

    struct Order {
        address venue;
        uint256 margin;
        bool open;
        bytes32 market;
        uint256 held; // on a spot market: how much of the token the vault received for this order
    }

    /// @notice A spot market whose token the vault holds, and the feed its fills are checked against.
    struct Spot {
        address base;
        IBannsPriceFeed feed;
        uint32 maxAge; // oldest price the check will accept, in seconds
    }

    /// @notice What the agent asks for when it opens a position. Nothing here is free-form.
    struct OrderRequest {
        bytes32 id;
        address venue;
        bytes32 market; // must be allowlisted for this venue
        bool long;
        uint256 margin;
        uint16 leverage;
        uint256 limit; // worst acceptable price, passed to the venue unchanged
    }

    struct Withdrawal {
        address to;
        uint256 amount;
        uint64 readyAt;
    }

    /// @notice A token other than the stablecoin the owner is taking out, and when it may leave.
    struct Rescue {
        address asset;
        address to;
        uint256 amount;
        uint64 readyAt;
    }

    /// @notice How long a looser set of rules waits before it can take effect.
    uint64 public constant RULE_DELAY = 1 days;
    uint64 public constant MAX_WITHDRAW_DELAY = 30 days;
    /// @notice How many orders can be open at once.
    uint8 public constant MAX_OPEN_ORDERS = 5;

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
    /// @notice When a venue becomes usable; zero if it is not allowlisted.
    mapping(address => uint64) public venueSince;
    /// @notice When a market at a venue becomes usable; zero if it is not allowlisted.
    mapping(address => mapping(bytes32 => uint64)) public marketSince;
    /// @notice Spot markets the vault checks fills on, by venue and market.
    mapping(address => mapping(bytes32 => Spot)) public spotOf;
    mapping(bytes32 => Order) public orders;
    /// @notice Margin of all open orders together, and how many are open.
    uint256 public openMargin;
    uint8 public openCount;
    /// @notice How much of each spot token backs open orders. Only the rest can be rescued.
    mapping(address => uint256) public heldTotal;

    /// @notice A new agent key the owner named, and when it takes over.
    address public pendingAgent;
    uint64 public pendingAgentAt;

    uint256 public pendingPerTxLimit;
    uint256 public pendingDailyLimit;
    uint64 public pendingPolicyAt;

    /// @notice How long money leaving on the owner's word has to wait. Zero means no wait.
    uint64 public withdrawDelay;
    uint64 public pendingWithdrawDelay;
    uint64 public pendingWithdrawDelayAt;
    /// @notice When the delay was last switched on or lengthened. Nothing lined up before then counts.
    uint64 public lockedSince;
    Withdrawal public pendingWithdrawal;
    Rescue public pendingRescue;
    /// @notice When a signed bann was first shown to the vault, by its digest.
    mapping(bytes32 => uint64) public announcedAt;

    /// @notice How many of the agent's calls through `attempt` the vault refused.
    uint64 public refusals;
    /// @dev The caller on whose behalf `attempt` is running a call; zero otherwise.
    address private _acting;

    event AutonomousSpend(address indexed payee, uint256 amount, bytes32 intentHash);
    event BannExecuted(bytes32 indexed id, address indexed payee, uint256 amount, bytes32 intentHash);
    event BannRevoked(bytes32 indexed id);
    event PolicyUpdated(uint256 perTxLimit, uint256 dailyLimit);
    event MerchantSet(address indexed merchant, bool allowed);
    event PausedSet(bool paused);
    event AgentSet(address indexed agent);
    event AgentQueued(address indexed agent, uint64 effectiveAt);
    event AgentCancelled();
    event RescueRequested(address indexed asset, address indexed to, uint256 amount, uint64 readyAt);
    event Rescued(address indexed asset, address indexed to, uint256 amount);
    event OwnerSet(address indexed owner);
    event AuditAnchored(bytes32 indexed root, uint64 seq);
    event Withdrawn(address indexed to, uint256 amount);
    event VenueSet(address indexed venue, bool allowed, uint64 usableFrom);
    event MarketSet(address indexed venue, bytes32 indexed market, bool allowed, uint64 usableFrom);
    event SpotMarketSet(address indexed venue, bytes32 indexed market, address base, address feed, uint32 maxAge);
    event PolicyQueued(uint256 perTxLimit, uint256 dailyLimit, uint64 effectiveAt);
    event PolicyCancelled();
    event WithdrawDelaySet(uint64 delay);
    event WithdrawDelayQueued(uint64 delay, uint64 effectiveAt);
    event WithdrawRequested(address indexed to, uint256 amount, uint64 readyAt);
    event WithdrawCancelled();
    event BannAnnounced(bytes32 indexed id, bytes32 digest, uint64 usableFrom);
    /// @notice A call the agent sent through `attempt` that the vault refused. `reason` is the
    ///         selector of the custom error; `callHash` is the hash of the refused calldata.
    event Refused(address indexed caller, bytes4 indexed selector, bytes4 indexed reason, bytes32 callHash);
    event RulesSet(Rules rules);
    event RulesQueued(Rules rules, uint64 effectiveAt);
    event RulesCancelled();
    event OrderOpened(bytes32 indexed id, address indexed venue, bytes32 indexed market, bool long, uint256 margin, uint16 leverage);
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
    error MarketNotAllowed();
    error NoPendingPolicy();
    error PolicyLocked();
    error BadDelay();
    error NoPendingDelay();
    error DelayLocked();
    error WithdrawNotRequested();
    error WithdrawLocked();
    error StalePrice();
    error FillOffPrice(uint256 got, uint256 fair);
    error SlippageRuleOff();
    error TooManyOrders();
    error ReturnedTooLittle(uint256 got, uint256 min);
    error NoPendingAgent();
    error AgentLocked();

    modifier onlyOwner() {
        if (_sender() != owner) revert NotOwner();
        _;
    }

    modifier onlyAgent() {
        if (_sender() != agent) revert NotAgent();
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
        bytes32 digest = bannDigest(b);
        if (!SignatureChecker.isValidSignatureNow(owner, digest, ownerSig)) revert BadSignature();
        if (withdrawDelay != 0) {
            // A signed payment is money leaving on the owner's word, so it waits like a withdrawal.
            uint64 seen = announcedAt[digest];
            if (seen <= lockedSince || block.timestamp < seen + withdrawDelay) revert WithdrawLocked();
        }
        if (amount > b.maxAmount) revert OverBannLimit();
        if (amount > token.balanceOf(address(this))) revert InsufficientBalance();
        used[b.id] = true;
        token.safeTransfer(b.payee, amount);
        emit BannExecuted(b.id, b.payee, amount, b.intentHash);
    }

    /// @notice Show the vault a signed bann, which starts its wait under a withdrawal delay.
    ///         Anyone may call it; only a bann the owner signed is recorded.
    function announceBann(Bann calldata b, bytes calldata ownerSig) external {
        bytes32 digest = bannDigest(b);
        if (!SignatureChecker.isValidSignatureNow(owner, digest, ownerSig)) revert BadSignature();
        if (announcedAt[digest] <= lockedSince) {
            announcedAt[digest] = uint64(block.timestamp);
            emit BannAnnounced(b.id, digest, uint64(block.timestamp) + withdrawDelay);
        }
    }

    /// @notice Open a position at an allowlisted venue and market, inside the owner's trading rules.
    /// @dev    The venue receives only the typed fields of the request. It can pull at most
    ///         `margin`, and whatever it sends back later comes to the vault and nowhere else.
    function openOrder(OrderRequest calldata o) external onlyAgent nonReentrant {
        if (paused) revert Paused();
        if (!isVenue(o.venue)) revert VenueNotAllowed();
        if (!isMarket(o.venue, o.market)) revert MarketNotAllowed();
        if (orders[o.id].venue != address(0)) revert OrderExists();
        _rollDay();
        Rules memory r = rules;
        if (block.timestamp < cooldownUntil) revert CooldownActive();
        if (_quiet(r)) revert QuietHours();
        if (o.leverage == 0 || (r.maxLeverage != 0 && o.leverage > r.maxLeverage)) revert OverLeverage();
        if (r.maxMargin != 0 && openMargin + o.margin > r.maxMargin) revert OverMargin();
        if (openCount >= MAX_OPEN_ORDERS) revert TooManyOrders();
        if (r.dailyLoss != 0 && lossToday >= r.dailyLoss) revert OverDailyLoss();
        uint256 before = token.balanceOf(address(this));
        if (o.margin > before) revert InsufficientBalance();
        Spot memory s = spotOf[o.venue][o.market];
        // Without a slippage rule nothing would stop a sandwiched fill, so the agent may not buy at all.
        if (s.base != address(0) && r.maxSlippageBps == 0) revert SlippageRuleOff();
        uint256 baseBefore = s.base == address(0) ? 0 : IERC20(s.base).balanceOf(address(this));

        orders[o.id] = Order(o.venue, o.margin, true, o.market, 0);
        token.forceApprove(o.venue, o.margin);
        IBannsVenue(o.venue).open(o.id, o.market, o.long, o.margin, o.leverage, o.limit, r.maxSlippageBps);
        token.forceApprove(o.venue, 0);
        uint256 pulled = before - token.balanceOf(address(this));
        orders[o.id].margin = pulled;
        openMargin += pulled;
        openCount += 1;
        if (s.base != address(0)) {
            // The vault counts what it was given for the money, and prices it itself.
            uint256 held = IERC20(s.base).balanceOf(address(this)) - baseBefore;
            orders[o.id].held = held;
            heldTotal[s.base] += held;
            _checkFill(_worth(s, held), pulled, r.maxSlippageBps);
        }
        emit OrderOpened(o.id, o.venue, o.market, o.long, pulled, o.leverage);
    }

    /// @notice Close a position. The vault works out the loss from what the venue sends back,
    ///         so nobody can report a losing trade as a winner to dodge the pause.
    /// @dev    Callable by the agent, the owner, or the venue itself (a liquidation). Closing
    ///         reduces risk, so it stays possible while the vault is frozen. The slippage rule
    ///         applies to everyone but the owner, who can always get out without a price feed.
    function closeOrder(bytes32 id) external nonReentrant {
        _close(id, 0);
    }

    /// @notice Close a position, refusing if less than `minReturned` comes back. An owner closing
    ///         in a hurry uses this so that a front-run sale reverts instead of filling at any price.
    function closeOrderAtLeast(bytes32 id, uint256 minReturned) external nonReentrant {
        _close(id, minReturned);
    }

    function _close(bytes32 id, uint256 minReturned) private {
        Order memory o = orders[id];
        if (!o.open) revert OrderNotOpen();
        address caller = _sender();
        if (caller != agent && caller != owner && caller != o.venue) revert NotAgent();
        uint16 bps = caller == owner ? 0 : rules.maxSlippageBps;
        if (o.held != 0 && caller != owner && bps == 0) revert SlippageRuleOff();
        _release(id, o);
        Spot memory s = spotOf[o.venue][o.market];
        // On a spot market the vault holds the token: the venue may take exactly this order's amount to sell.
        if (o.held != 0) IERC20(s.base).forceApprove(o.venue, o.held);

        // Re-entering close or open reverts (nonReentrant). A balance that shrinks during the call
        // makes the subtraction below revert; one that grows means someone paid into the vault.
        uint256 before = token.balanceOf(address(this));
        // slither-disable-next-line reentrancy-balance
        IBannsVenue(o.venue).close(id, bps);
        uint256 returned = token.balanceOf(address(this)) - before;
        if (o.held != 0) {
            IERC20(s.base).forceApprove(o.venue, 0);
            if (bps != 0) _checkFill(returned, _worth(s, o.held), bps);
        }
        if (returned < minReturned) revert ReturnedTooLittle(returned, minReturned);
        _settle(id, o.margin, returned);
    }

    /// @notice Give up on an order the venue can no longer close, for example a spot token whose
    ///         pool has dried up. The whole margin counts as lost, and a spot token the vault holds
    ///         for it stops backing the order, so the owner can rescue it.
    function writeOff(bytes32 id) external onlyOwner nonReentrant {
        Order memory o = orders[id];
        if (!o.open) revert OrderNotOpen();
        _release(id, o);
        _settle(id, o.margin, 0);
    }

    /// @dev The order stops counting as open.
    function _release(bytes32 id, Order memory o) private {
        orders[id].open = false;
        openMargin -= o.margin;
        openCount -= 1;
        if (o.held != 0) heldTotal[spotOf[o.venue][o.market].base] -= o.held;
    }

    /// @dev Record what a closed order lost; a loss starts the cooldown.
    function _settle(bytes32 id, uint256 margin, uint256 returned) private {
        uint256 loss = returned < margin ? margin - returned : 0;
        if (loss != 0) {
            _rollDay();
            lossToday += loss;
            if (rules.cooldown != 0) cooldownUntil = uint64(block.timestamp) + rules.cooldown;
        }
        emit OrderClosed(id, returned, loss);
    }

    /// @notice Commit the Merkle root of the agent's tamper-evident activity log.
    function anchorAudit(bytes32 root, uint64 seq) external {
        address caller = _sender();
        if (caller != agent && caller != owner) revert NotAgent();
        emit AuditAnchored(root, seq);
    }

    /// @notice Run one of the agent's calls and, if the vault refuses it, record the refusal as an
    ///         event instead of reverting. The call is checked exactly as if the agent had sent it
    ///         directly, and a refused call changes nothing.
    /// @dev    A reverted transaction leaves no log. Routing the agent's calls through here makes
    ///         every refusal countable on-chain. A thief with the key can still call directly and
    ///         simply revert; that changes what is logged, never what is allowed.
    function attempt(bytes calldata call) external returns (bool ok) {
        // Only the agent, so a nested `attempt` (which the vault itself would be calling) is refused too.
        if (msg.sender != agent) revert NotAgent();
        _acting = msg.sender;
        bytes memory answer;
        (ok, answer) = address(this).call(call);
        _acting = address(0);
        if (!ok) {
            refusals += 1;
            emit Refused(msg.sender, bytes4(call), bytes4(answer), keccak256(call));
        }
    }

    // ---------------------------------------------------------------- owner

    function revokeBann(bytes32 id) external onlyOwner {
        revoked[id] = true;
        emit BannRevoked(id);
    }

    /// @notice Change the pocket-money limits. Lowering applies at once, also when the other limit
    ///         is raised in the same call. Raising either one is queued, like loosening a rule.
    function setPolicy(uint256 perTxLimit_, uint256 dailyLimit_) external onlyOwner {
        perTxLimit = perTxLimit_ < perTxLimit ? perTxLimit_ : perTxLimit;
        dailyLimit = dailyLimit_ < dailyLimit ? dailyLimit_ : dailyLimit;
        emit PolicyUpdated(perTxLimit, dailyLimit);
        if (perTxLimit_ == perTxLimit && dailyLimit_ == dailyLimit) {
            pendingPolicyAt = 0;
        } else {
            pendingPerTxLimit = perTxLimit_;
            pendingDailyLimit = dailyLimit_;
            pendingPolicyAt = uint64(block.timestamp) + _loosenDelay();
            emit PolicyQueued(perTxLimit_, dailyLimit_, pendingPolicyAt);
        }
    }

    /// @notice Put queued limits into force once their delay has passed. Anyone may call it.
    function applyPolicy() external {
        if (pendingPolicyAt == 0) revert NoPendingPolicy();
        if (block.timestamp < pendingPolicyAt) revert PolicyLocked();
        perTxLimit = pendingPerTxLimit;
        dailyLimit = pendingDailyLimit;
        pendingPolicyAt = 0;
        emit PolicyUpdated(perTxLimit, dailyLimit);
    }

    function cancelPolicy() external onlyOwner {
        if (pendingPolicyAt == 0) revert NoPendingPolicy();
        pendingPolicyAt = 0;
        emit PolicyCancelled();
    }

    function setMerchant(address merchant, bool allowed) external onlyOwner {
        isMerchant[merchant] = allowed;
        emit MerchantSet(merchant, allowed);
    }

    /// @notice Allowlist or remove a venue. Under a withdrawal delay a new venue becomes usable
    ///         only after that delay, since a venue is somewhere money can go.
    function setVenue(address venue, bool allowed) external onlyOwner {
        if (!allowed) venueSince[venue] = 0;
        else if (venueSince[venue] == 0) venueSince[venue] = uint64(block.timestamp) + withdrawDelay;
        emit VenueSet(venue, allowed, venueSince[venue]);
    }

    /// @notice Allowlist or remove one market at a venue. Orders in any other market are refused.
    ///         Like a venue, a new market becomes usable only after the withdrawal delay.
    function setMarket(address venue, bytes32 market, bool allowed) external onlyOwner {
        if (!allowed) marketSince[venue][market] = 0;
        else if (marketSince[venue][market] == 0) marketSince[venue][market] = uint64(block.timestamp) + withdrawDelay;
        emit MarketSet(venue, market, allowed, marketSince[venue][market]);
    }

    /// @notice Allowlist a spot market whose token the vault itself will hold, with the price feed
    ///         the vault checks every fill against. Set once per market. The feed decides what a fill
    ///         is worth, so the market waits the withdrawal delay even if it was allowlisted before.
    /// @dev    The venue must send the bought token to the vault, and take it back only when the
    ///         order is closed; the vault approves exactly the order's amount for that.
    function setSpotMarket(address venue, bytes32 market, address base, IBannsPriceFeed feed, uint32 maxAge) external onlyOwner {
        if (base == address(0) || address(feed) == address(0) || base == address(token)) revert ZeroAddress();
        if (maxAge == 0 || spotOf[venue][market].base != address(0)) revert BadRules();
        marketSince[venue][market] = uint64(block.timestamp) + withdrawDelay;
        spotOf[venue][market] = Spot(base, feed, maxAge);
        emit MarketSet(venue, market, true, marketSince[venue][market]);
        emit SpotMarketSet(venue, market, base, address(feed), maxAge);
    }

    /// @notice Change the trading rules. Whatever is at least as strict as the current rules
    ///         applies at once, field by field. If anything is looser, the whole set is queued and
    ///         can be applied after `RULE_DELAY`, or after the withdrawal delay if that is longer.
    function setRules(Rules calldata r) external onlyOwner {
        if (r.quietStart >= 1440 || r.quietEnd >= 1440 || r.maxSlippageBps > 10_000) revert BadRules();
        bool tighter = _tighter(r, rules);
        rules = _stricter(r, rules);
        emit RulesSet(rules);
        if (tighter) {
            pendingRulesAt = 0;
        } else {
            pendingRules = r;
            pendingRulesAt = uint64(block.timestamp) + _loosenDelay();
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

    /// @notice Rotate the agent key (e.g. after an enclave upgrade or a suspected leak). Switching
    ///         the agent off (the zero address) is instant. A new key can spend, so under a
    ///         withdrawal delay it takes over only once that delay has passed.
    function setAgent(address agent_) external onlyOwner {
        if (agent_ == address(0) || withdrawDelay == 0) {
            agent = agent_;
            pendingAgentAt = 0;
            emit AgentSet(agent_);
        } else {
            pendingAgent = agent_;
            pendingAgentAt = uint64(block.timestamp) + withdrawDelay;
            emit AgentQueued(agent_, pendingAgentAt);
        }
    }

    /// @notice Hand over to the queued agent key once its wait has passed. Anyone may call it.
    function applyAgent() external {
        if (pendingAgentAt == 0) revert NoPendingAgent();
        if (block.timestamp < pendingAgentAt) revert AgentLocked();
        agent = pendingAgent;
        pendingAgentAt = 0;
        emit AgentSet(agent);
    }

    function cancelAgent() external onlyOwner {
        if (pendingAgentAt == 0) revert NoPendingAgent();
        pendingAgentAt = 0;
        emit AgentCancelled();
    }

    /// @notice Hand the vault to a new owner, for example after the old key leaked. Everything the
    ///         old key lined up (looser limits or rules, a new agent, a shorter delay, a withdrawal
    ///         or rescue) is dropped, so a thief's queue does not outlive the handover.
    function setOwner(address owner_) external onlyOwner {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
        pendingPolicyAt = 0;
        pendingRulesAt = 0;
        pendingAgentAt = 0;
        pendingWithdrawDelayAt = 0;
        delete pendingWithdrawal;
        delete pendingRescue;
        emit OwnerSet(owner_);
    }

    /// @notice Set how long withdrawals wait. Lengthening applies at once and drops anything
    ///         lined up beforehand. Shortening waits for the current delay, and a day at least.
    function setWithdrawDelay(uint64 delay) external onlyOwner {
        if (delay > MAX_WITHDRAW_DELAY) revert BadDelay();
        if (delay >= withdrawDelay) {
            if (delay > withdrawDelay) {
                lockedSince = uint64(block.timestamp);
                delete pendingWithdrawal;
                delete pendingRescue;
            }
            withdrawDelay = delay;
            pendingWithdrawDelayAt = 0;
            emit WithdrawDelaySet(delay);
        } else {
            pendingWithdrawDelay = delay;
            pendingWithdrawDelayAt = uint64(block.timestamp) + _loosenDelay();
            emit WithdrawDelayQueued(delay, pendingWithdrawDelayAt);
        }
    }

    /// @notice Put a queued, shorter delay into force once its wait has passed. Anyone may call it.
    function applyWithdrawDelay() external {
        if (pendingWithdrawDelayAt == 0) revert NoPendingDelay();
        if (block.timestamp < pendingWithdrawDelayAt) revert DelayLocked();
        withdrawDelay = pendingWithdrawDelay;
        pendingWithdrawDelayAt = 0;
        emit WithdrawDelaySet(withdrawDelay);
    }

    /// @notice Line up a withdrawal. It can be carried out once the withdrawal delay has passed.
    function requestWithdraw(address to, uint256 amount) external onlyOwner {
        pendingWithdrawal = Withdrawal(to, amount, uint64(block.timestamp) + withdrawDelay);
        emit WithdrawRequested(to, amount, pendingWithdrawal.readyAt);
    }

    function cancelWithdraw() external onlyOwner {
        if (pendingWithdrawal.readyAt == 0) revert WithdrawNotRequested();
        delete pendingWithdrawal;
        emit WithdrawCancelled();
    }

    /// @notice Take money out. With no withdrawal delay it leaves at once. With one, it must be
    ///         the withdrawal that was requested, and its wait must be over.
    function withdraw(address to, uint256 amount) external onlyOwner {
        if (withdrawDelay != 0) {
            Withdrawal memory w = pendingWithdrawal;
            if (w.readyAt == 0 || w.to != to || w.amount != amount) revert WithdrawNotRequested();
            if (block.timestamp < w.readyAt) revert WithdrawLocked();
            delete pendingWithdrawal;
        }
        token.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }

    /// @notice Line up taking out a token other than the vault's stablecoin, such as a spot token
    ///         left over from a written-off order. It waits like a withdrawal.
    function requestRescue(address asset, address to, uint256 amount) external onlyOwner {
        if (asset == address(token)) revert BadRules();
        pendingRescue = Rescue(asset, to, amount, uint64(block.timestamp) + withdrawDelay);
        emit RescueRequested(asset, to, amount, pendingRescue.readyAt);
    }

    /// @notice Take out a token other than the stablecoin. Tokens that back an open order stay.
    function rescue(address asset, address to, uint256 amount) external onlyOwner nonReentrant {
        if (asset == address(token)) revert BadRules();
        if (withdrawDelay != 0) {
            Rescue memory w = pendingRescue;
            if (w.readyAt == 0 || w.asset != asset || w.to != to || w.amount != amount) revert WithdrawNotRequested();
            if (block.timestamp < w.readyAt) revert WithdrawLocked();
            delete pendingRescue;
        }
        if (amount + heldTotal[asset] > IERC20(asset).balanceOf(address(this))) revert InsufficientBalance();
        IERC20(asset).safeTransfer(to, amount);
        emit Rescued(asset, to, amount);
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

    function isVenue(address venue) public view returns (bool) {
        uint64 from = venueSince[venue];
        return from != 0 && block.timestamp >= from;
    }

    function isMarket(address venue, bytes32 market) public view returns (bool) {
        uint64 from = marketSince[venue][market];
        return from != 0 && block.timestamp >= from;
    }

    /// @dev Who is really calling: the agent when `attempt` is running a call for it.
    function _sender() private view returns (address) {
        return msg.sender == address(this) ? _acting : msg.sender;
    }

    /// @dev How long anything that lets more money out has to wait.
    function _loosenDelay() private view returns (uint64) {
        return withdrawDelay > RULE_DELAY ? withdrawDelay : RULE_DELAY;
    }

    /// @dev What `amount` of the market's token is worth in the vault's stablecoin, at the feed's
    ///      price. The stablecoin is taken to be worth one dollar.
    function _worth(Spot memory s, uint256 amount) private view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = s.feed.latestRoundData();
        if (answer <= 0 || block.timestamp > updatedAt + s.maxAge) revert StalePrice();
        uint256 scale = 10 ** IERC20Metadata(address(token)).decimals();
        uint256 unit = 10 ** IERC20Metadata(s.base).decimals() * 10 ** s.feed.decimals();
        return (amount * uint256(answer) * scale) / unit;
    }

    /// @dev Refuse a fill worth less than `fair` by more than the owner's cap.
    function _checkFill(uint256 got, uint256 fair, uint16 bps) private pure {
        if (got * 10_000 < fair * (10_000 - bps)) revert FillOffPrice(got, fair);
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
            && _capKept(n.maxMargin, o.maxMargin) && _capKept(n.dailyLoss, o.dailyLoss)
            && _capKept(n.maxSlippageBps, o.maxSlippageBps);
    }

    /// @dev The stricter of two rule sets, field by field. A quiet window replaces the old one only
    ///      where `_tighter` would keep it (no window before, or the same one).
    function _stricter(Rules calldata n, Rules memory o) private pure returns (Rules memory s) {
        s.cooldown = n.cooldown > o.cooldown ? n.cooldown : o.cooldown;
        bool quietKept = o.quietStart == o.quietEnd || (n.quietStart == o.quietStart && n.quietEnd == o.quietEnd);
        (s.quietStart, s.quietEnd) = quietKept ? (n.quietStart, n.quietEnd) : (o.quietStart, o.quietEnd);
        s.maxLeverage = uint16(_cap(n.maxLeverage, o.maxLeverage));
        s.maxMargin = _cap(n.maxMargin, o.maxMargin);
        s.dailyLoss = _cap(n.dailyLoss, o.dailyLoss);
        s.maxSlippageBps = uint16(_cap(n.maxSlippageBps, o.maxSlippageBps));
    }

    /// @dev The stricter cap: zero means none, so any cap beats none, and otherwise the lower wins.
    function _cap(uint256 n, uint256 o) private pure returns (uint256) {
        if (o == 0) return n;
        if (n == 0) return o;
        return n < o ? n : o;
    }

    /// @dev A cap is kept when there was none, or the new one is set and no higher.
    function _capKept(uint256 n, uint256 o) private pure returns (bool) {
        return o == 0 || (n != 0 && n <= o);
    }
}
