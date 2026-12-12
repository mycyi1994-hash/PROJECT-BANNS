// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IBannsVenue} from "./BannsVault.sol";

interface IPancakeRouter {
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline)
        external
        returns (uint256[] memory amounts);
}

interface IPriceFeed {
    function decimals() external view returns (uint8);

    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

/// @title PancakeSpotVenue
/// @notice Puts a PancakeSwap v2 router behind a BannsVault's order gate. Opening an order buys the
///         market's token with the vault's stablecoin and keeps it here for that vault; closing sells
///         it and sends the stablecoin back to the vault, which then measures its own profit or loss.
///
///         The agent chooses only what the vault's typed order allows: which listed token, how much,
///         and its own minimum. It cannot choose a route, a pool or a recipient. If the vault's owner
///         set a slippage rule, every fill is also checked against a price feed, so an agent that has
///         been hijacked cannot sell the position into a pool it has pushed out of line.
/// @dev    No owner and no settings after deployment. The stablecoin is taken to be worth one dollar,
///         which is the price the feeds quote against. Spot only: one times, buy to open.
contract PancakeSpotVenue is IBannsVenue {
    using SafeERC20 for IERC20;

    struct Position {
        address base;
        uint256 amount;
    }

    IPancakeRouter public immutable router;
    IERC20 public immutable quote;
    /// @notice Oldest price the slippage check will accept, in seconds.
    uint256 public immutable maxPriceAge;
    uint256 private immutable _quoteUnit;

    /// @notice The price feed (token / USD) for each token that can be traded here.
    mapping(address => IPriceFeed) public feedOf;
    /// @notice Open positions, by vault and then by the vault's order id.
    mapping(address => mapping(bytes32 => Position)) public positions;

    event Bought(address indexed vault, bytes32 indexed id, address indexed base, uint256 paid, uint256 received);
    event Sold(address indexed vault, bytes32 indexed id, address indexed base, uint256 sold, uint256 received);

    error SpotOnly();
    error UnknownMarket();
    error PositionExists();
    error NoPosition();
    error StalePrice();
    error SlippageTooHigh(uint256 got, uint256 atReferencePrice);

    constructor(IPancakeRouter router_, IERC20 quote_, address[] memory bases, IPriceFeed[] memory feeds, uint256 maxPriceAge_) {
        router = router_;
        quote = quote_;
        maxPriceAge = maxPriceAge_;
        _quoteUnit = 10 ** IERC20Metadata(address(quote_)).decimals();
        for (uint256 i = 0; i < bases.length; i++) feedOf[bases[i]] = feeds[i];
    }

    /// @notice The market id a vault uses for a token: the token's address, left-padded.
    function marketOf(address base) external pure returns (bytes32) {
        return bytes32(uint256(uint160(base)));
    }

    function open(bytes32 id, bytes32 market, bool long, uint256 margin, uint16 leverage, uint256 limit, uint16 maxSlippageBps)
        external
    {
        if (!long || leverage != 1) revert SpotOnly();
        address base = address(uint160(uint256(market)));
        if (address(feedOf[base]) == address(0)) revert UnknownMarket();
        if (positions[msg.sender][id].amount != 0) revert PositionExists();

        quote.safeTransferFrom(msg.sender, address(this), margin);
        uint256 got = _swap(address(quote), base, margin, limit, address(this));
        if (maxSlippageBps != 0) {
            uint256 fair = (margin * _unit(base) * _feedUnit(base)) / (_price(base) * _quoteUnit);
            if (got * 10_000 < fair * (10_000 - maxSlippageBps)) revert SlippageTooHigh(got, fair);
        }
        positions[msg.sender][id] = Position(base, got);
        emit Bought(msg.sender, id, base, margin, got);
    }

    function close(bytes32 id, uint16 maxSlippageBps) external {
        Position memory p = positions[msg.sender][id];
        if (p.amount == 0) revert NoPosition();
        delete positions[msg.sender][id];

        uint256 got = _swap(p.base, address(quote), p.amount, 0, msg.sender);
        if (maxSlippageBps != 0) {
            uint256 fair = (p.amount * _price(p.base) * _quoteUnit) / (_unit(p.base) * _feedUnit(p.base));
            if (got * 10_000 < fair * (10_000 - maxSlippageBps)) revert SlippageTooHigh(got, fair);
        }
        emit Sold(msg.sender, id, p.base, p.amount, got);
    }

    function _swap(address from, address to, uint256 amount, uint256 minOut, address recipient) private returns (uint256) {
        address[] memory path = new address[](2);
        path[0] = from;
        path[1] = to;
        IERC20(from).forceApprove(address(router), amount);
        uint256[] memory amounts = router.swapExactTokensForTokens(amount, minOut, path, recipient, block.timestamp);
        return amounts[1];
    }

    function _price(address base) private view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = feedOf[base].latestRoundData();
        if (answer <= 0 || block.timestamp - updatedAt > maxPriceAge) revert StalePrice();
        return uint256(answer);
    }

    function _unit(address base) private view returns (uint256) {
        return 10 ** IERC20Metadata(base).decimals();
    }

    function _feedUnit(address base) private view returns (uint256) {
        return 10 ** feedOf[base].decimals();
    }
}
