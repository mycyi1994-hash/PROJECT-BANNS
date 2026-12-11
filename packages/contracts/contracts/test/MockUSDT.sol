// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Test token with 18 decimals, like BEP-20 USDT on BNB Smart Chain.
contract MockUSDT is ERC20 {
    constructor() ERC20("Tether USD (mock)", "USDT") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
