// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The few Foundry cheatcodes these tests use, so they need no library checkout.
interface Vm {
    function warp(uint256 timestamp) external;

    function prank(address sender) external;

    function addr(uint256 privateKey) external pure returns (address);

    function sign(uint256 privateKey, bytes32 digest) external pure returns (uint8 v, bytes32 r, bytes32 s);

    function snapshotState() external returns (uint256 id);

    function revertToState(uint256 id) external returns (bool);
}

Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

/// @dev The owner's key. The tests sign approvals with it, as the owner's phone would.
uint256 constant OWNER_KEY = 0xA11CE;

/// @dev How Foundry is told which functions of which contract to call at random.
struct FuzzSelector {
    address addr;
    bytes4[] selectors;
}

abstract contract Tools {
    /// @notice The first rule a run broke, in words. Empty while every rule holds.
    string public broken;

    function _break(string memory what) internal {
        if (bytes(broken).length == 0) broken = what;
    }

    function _bound(uint256 x, uint256 lo, uint256 hi) internal pure returns (uint256) {
        return lo + (x % (hi - lo + 1));
    }

    function _sign(bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(OWNER_KEY, digest);
        return abi.encodePacked(r, s, v);
    }
}
