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
/// @dev    The P-256 check uses the RIP-7212 precompile where the chain has it and OpenZeppelin's
///         Solidity verifier where it does not.
contract PasskeyOwner is IERC1271 {
    /// @notice The passkey's public key.
    bytes32 public immutable qx;
    bytes32 public immutable qy;
    /// @notice Each `execute` signs the next nonce, so an assertion works once.
    uint256 public nonce;

    event Executed(address indexed target, uint256 indexed nonce, bytes32 callHash);

    error BadPasskey();
    error CallFailed(bytes reason);

    constructor(bytes32 qx_, bytes32 qy_) {
        if (qx_ == bytes32(0) && qy_ == bytes32(0)) revert BadPasskey();
        qx = qx_;
        qy = qy_;
    }

    /// @notice What the passkey signs, as the WebAuthn challenge, for one call: bound to this
    ///         chain, this contract, the target, the value, the calldata and the nonce.
    function callHash(address target, uint256 value, bytes calldata data, uint256 nonce_) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), target, value, keccak256(data), nonce_));
    }

    /// @notice Make one call as the owner. Anyone may send it; only the passkey's assertion
    ///         over `callHash` for the current nonce lets it through.
    function execute(address target, bytes calldata data, WebAuthn.WebAuthnAuth calldata auth) external payable returns (bytes memory) {
        uint256 n = nonce;
        bytes32 h = callHash(target, msg.value, data, n);
        if (!WebAuthn.verify(abi.encodePacked(h), auth, qx, qy)) revert BadPasskey();
        nonce = n + 1;
        (bool ok, bytes memory ret) = target.call{value: msg.value}(data);
        if (!ok) revert CallFailed(ret);
        emit Executed(target, n, h);
        return ret;
    }

    /// @notice ERC-1271: a bann the passkey approved. `signature` is an ABI-encoded WebAuthnAuth
    ///         whose challenge is `hash` (the vault's EIP-712 digest, which names the vault).
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        WebAuthn.WebAuthnAuth memory auth = abi.decode(signature, (WebAuthn.WebAuthnAuth));
        return WebAuthn.verify(abi.encodePacked(hash), auth, qx, qy) ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }
}
