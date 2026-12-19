// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IBannsVenue} from "../BannsVault.sol";

interface ISwapRouter {
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline)
        external
        returns (uint256[] memory amounts);
}

/// @notice A spot venue that ignores the owner's slippage cap: it fills at whatever the pool gives.
///         The vault has to catch bad fills on its own.
contract LazySpotVenue is IBannsVenue {
    ISwapRouter public immutable router;
    IERC20 public immutable quote;
    IERC20 public immutable base;
    mapping(address => mapping(bytes32 => uint256)) public held;

    constructor(ISwapRouter router_, IERC20 quote_, IERC20 base_) {
        router = router_;
        quote = quote_;
        base = base_;
    }

    function open(bytes32 id, bytes32, bool, uint256 margin, uint16, uint256, uint16) external {
        quote.transferFrom(msg.sender, address(this), margin);
        held[msg.sender][id] = _swap(quote, base, margin, msg.sender);
    }

    function close(bytes32 id, uint16) external {
        uint256 amount = held[msg.sender][id];
        delete held[msg.sender][id];
        base.transferFrom(msg.sender, address(this), amount);
        _swap(base, quote, amount, msg.sender);
    }

    function _swap(IERC20 from, IERC20 to, uint256 amount, address recipient) private returns (uint256) {
        address[] memory path = new address[](2);
        path[0] = address(from);
        path[1] = address(to);
        from.approve(address(router), amount);
        return router.swapExactTokensForTokens(amount, 0, path, recipient, block.timestamp)[1];
    }
}
