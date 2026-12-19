// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IBannsVenue} from "./BannsVault.sol";

interface IPancakeRouter {
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline)
        external
        returns (uint256[] memory amounts);
}

/// @notice What the adapter asks of the vault that calls it.
interface IBannsSpotVault {
    function spotOf(address venue, bytes32 market) external view returns (address base, address feed, uint32 maxAge);
}

/// @title PancakeSpotVenue
/// @notice Puts a PancakeSwap v2 router behind a BannsVault's order gate. Opening an order buys the
///         market's token with the vault's stablecoin and sends it to the vault; closing takes that
///         amount back from the vault, sells it and sends the stablecoin to the vault.
///
///         The vault therefore sees both fills itself and checks them against its own price feed, so
///         the owner's slippage rule does not depend on this adapter. It trades only for a vault
///         that has set this market up as a spot market with a feed, and such a vault lets its agent
///         trade only while a slippage rule is set, so that check is always there for the agent.
///
///         The agent chooses only what the vault's typed order allows: which listed token, how much,
///         and its own minimum. It cannot choose a route, a pool or a recipient.
/// @dev    No owner and no settings after deployment. Spot only: one times, buy to open.
contract PancakeSpotVenue is IBannsVenue {
    using SafeERC20 for IERC20;

    struct Position {
        address base;
        uint256 amount;
    }

    IPancakeRouter public immutable router;
    IERC20 public immutable quote;

    /// @notice The tokens that can be traded here.
    mapping(address => bool) public isListed;
    /// @notice Open positions, by vault and then by the vault's order id.
    mapping(address => mapping(bytes32 => Position)) public positions;

    event Bought(address indexed vault, bytes32 indexed id, address indexed base, uint256 paid, uint256 received);
    event Sold(address indexed vault, bytes32 indexed id, address indexed base, uint256 sold, uint256 received);

    error SpotOnly();
    error UnknownMarket();
    error NotSpotMarket();
    error PositionExists();
    error NoPosition();

    constructor(IPancakeRouter router_, IERC20 quote_, address[] memory bases) {
        router = router_;
        quote = quote_;
        for (uint256 i = 0; i < bases.length; i++) isListed[bases[i]] = true;
    }

    /// @notice The market id a vault uses for a token: the token's address, left-padded.
    function marketOf(address base) external pure returns (bytes32) {
        return bytes32(uint256(uint160(base)));
    }

    function open(bytes32 id, bytes32 market, bool long, uint256 margin, uint16 leverage, uint256 limit, uint16) external {
        if (!long || leverage != 1) revert SpotOnly();
        address base = address(uint160(uint256(market)));
        if (!isListed[base]) revert UnknownMarket();
        // Only for a vault that holds the token itself and prices the fill with its own feed.
        (address held,,) = IBannsSpotVault(msg.sender).spotOf(address(this), market);
        if (held != base) revert NotSpotMarket();
        if (positions[msg.sender][id].amount != 0) revert PositionExists();

        quote.safeTransferFrom(msg.sender, address(this), margin);
        uint256 got = _swap(address(quote), base, margin, limit, msg.sender);
        positions[msg.sender][id] = Position(base, got);
        emit Bought(msg.sender, id, base, margin, got);
    }

    function close(bytes32 id, uint16) external {
        Position memory p = positions[msg.sender][id];
        if (p.amount == 0) revert NoPosition();
        delete positions[msg.sender][id];

        IERC20(p.base).safeTransferFrom(msg.sender, address(this), p.amount);
        uint256 got = _swap(p.base, address(quote), p.amount, 0, msg.sender);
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
}
