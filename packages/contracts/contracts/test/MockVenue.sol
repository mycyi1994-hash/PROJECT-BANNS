// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IBannsVenue} from "../BannsVault.sol";

interface IVaultOrders {
    function closeOrder(bytes32 id) external;
}

/// @notice Stand-in for a trading venue. A test decides how each position ends with `settle`.
contract MockVenue is IBannsVenue {
    struct Position {
        address vault;
        bytes32 market;
        bool long;
        uint256 margin;
        uint16 leverage;
        uint256 limit;
        bool open;
    }

    IERC20 public immutable token;
    mapping(bytes32 => Position) public positions;
    mapping(bytes32 => uint256) public payout;

    constructor(IERC20 token_) {
        token = token_;
    }

    function open(bytes32 id, bytes32 market, bool long, uint256 margin, uint16 leverage, uint256 limit, uint16) external {
        token.transferFrom(msg.sender, address(this), margin);
        positions[id] = Position(msg.sender, market, long, margin, leverage, limit, true);
        payout[id] = margin;
    }

    /// @dev The market moved: this is what the position is worth when it closes.
    function settle(bytes32 id, uint256 worth) external {
        payout[id] = worth;
    }

    function close(bytes32 id, uint16) external {
        Position storage p = positions[id];
        require(p.open && msg.sender == p.vault, "not open");
        p.open = false;
        token.transfer(p.vault, payout[id]);
    }

    /// @dev The venue closes the position itself and the margin is gone.
    function liquidate(bytes32 id) external {
        payout[id] = 0;
        IVaultOrders(positions[id].vault).closeOrder(id);
    }
}
