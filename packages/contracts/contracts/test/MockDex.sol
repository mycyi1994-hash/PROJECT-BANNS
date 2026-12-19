// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Stand-in for a PancakeSwap v2 router with one constant-product pool and the same 0.25% fee,
///         for the unit tests. On the testnet the adapter talks to the real router.
contract MockRouter {
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline)
        external
        returns (uint256[] memory amounts)
    {
        require(block.timestamp <= deadline, "EXPIRED");
        IERC20 tokenIn = IERC20(path[0]);
        IERC20 tokenOut = IERC20(path[1]);
        uint256 withFee = amountIn * 9975;
        uint256 out = (withFee * tokenOut.balanceOf(address(this))) / (tokenIn.balanceOf(address(this)) * 10_000 + withFee);
        require(out >= amountOutMin, "INSUFFICIENT_OUTPUT_AMOUNT");
        tokenIn.transferFrom(msg.sender, address(this), amountIn);
        tokenOut.transfer(to, out);
        amounts = new uint256[](2);
        amounts[0] = amountIn;
        amounts[1] = out;
    }
}

/// @notice Stand-in for a Chainlink price feed.
contract MockFeed {
    uint8 public constant decimals = 8;
    int256 public price;
    uint256 public updatedAt;

    constructor(int256 price_) {
        set(price_);
    }

    function set(int256 price_) public {
        price = price_;
        updatedAt = block.timestamp;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, price, updatedAt, updatedAt, 1);
    }
}
