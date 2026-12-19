// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";

/// @title PasskeyOwner
/// @notice An owner for a BannsVault that is a passkey on the person's phone instead of a seed
///         phrase. The vault sees this contract as its owner: owner-only calls arrive through
///         `execute`, and approvals (banns) are checked through ERC-1271 `isValidSignature`.
///         Both need a WebAuthn assertion from the passkey with user verification (Face ID,
///         fingerprint or PIN), so whoever relays the transaction, and whoever holds the agent key,
///         can do nothing the passkey did not sign.
///         Every call the passkey signs carries a deadline, and the passkey can be replaced by a
///         call it signs itself (for example a new phone). There is no recovery if the passkey is
///         lost: name a second owner-capable key before that happens.
/// @dev    The P-256 check uses the RIP-7212 precompile where the chain has it and OpenZeppelin's
///         Solidity verifier where it does not.
contract PasskeyOwner is IERC1271 {
    /// @notice The passkey's public key. Replaced only by a call the current passkey signed.
    bytes32 public qx;
    bytes32 public qy;
    /// @notice Each `execute` signs the next nonce, so an assertion works once.
    uint256 public nonce;

    event Executed(address indexed target, uint256 indexed nonce, bytes32 callHash);
    event PasskeySet(bytes32 qx, bytes32 qy);

    error BadPasskey();
    error CallFailed(bytes reason);
    error Expired();
    error NotSelf();

    constructor(bytes32 qx_, bytes32 qy_) {
        if (qx_ == bytes32(0) && qy_ == bytes32(0)) revert BadPasskey();
        qx = qx_;
        qy = qy_;
    }

    /// @notice What the passkey signs, as the WebAuthn challenge, for one call: bound to this
    ///         chain, this contract, the target, the value, the calldata, the nonce and a deadline.
    function callHash(address target, uint256 value, bytes calldata data, uint256 nonce_, uint64 deadline) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), target, value, keccak256(data), nonce_, deadline));
    }

    /// @notice Make one call as the owner. Anyone may send it; only the passkey's assertion
    ///         over `callHash` for the current nonce lets it through, and only until `deadline`.
    ///         A signed call that was never sent cannot be held back and used much later.
    function execute(address target, bytes calldata data, uint64 deadline, WebAuthn.WebAuthnAuth calldata auth)
        external
        payable
        returns (bytes memory)
    {
        if (block.timestamp > deadline) revert Expired();
        uint256 n = nonce;
        bytes32 h = callHash(target, msg.value, data, n, deadline);
        if (!WebAuthn.verify(abi.encodePacked(h), auth, qx, qy)) revert BadPasskey();
        nonce = n + 1;
        (bool ok, bytes memory ret) = target.call{value: msg.value}(data);
        if (!ok) revert CallFailed(ret);
        emit Executed(target, n, h);
        return ret;
    }

    /// @notice Replace the passkey. Callable only through `execute`, so the current passkey signs it.
    function setPasskey(bytes32 qx_, bytes32 qy_) external {
        if (msg.sender != address(this)) revert NotSelf();
        if (qx_ == bytes32(0) && qy_ == bytes32(0)) revert BadPasskey();
        qx = qx_;
        qy = qy_;
        emit PasskeySet(qx_, qy_);
    }

    /// @notice ERC-1271: a bann the passkey approved. `signature` is an ABI-encoded WebAuthnAuth
    ///         whose challenge is `hash` (the vault's EIP-712 digest, which names the vault).
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        WebAuthn.WebAuthnAuth memory auth = abi.decode(signature, (WebAuthn.WebAuthnAuth));
        return WebAuthn.verify(abi.encodePacked(hash), auth, qx, qy) ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }
}
