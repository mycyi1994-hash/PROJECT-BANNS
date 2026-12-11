// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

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
/// @dev    packages/core/src/vault.ts mirrors this contract; the differential test vectors
///         in packages/core/test/vectors keep the two in lock-step.
contract BannsVault is EIP712 {
    using SafeERC20 for IERC20;

    struct Bann {
        bytes32 id;
        address payee;
        uint256 maxAmount;
        uint64 validAfter;
        uint64 validUntil;
        bytes32 intentHash;
    }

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

    /// @notice Emergency stop: freezes both lanes until unpaused.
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
        }
    }
}
