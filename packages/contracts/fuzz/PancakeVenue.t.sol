// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {vm, OWNER_KEY, FuzzSelector, Tools} from "./Vm.sol";
import {BannsVault} from "../contracts/BannsVault.sol";
import {PancakeSpotVenue, IPancakeRouter} from "../contracts/PancakeSpotVenue.sol";
import {IBannsPriceFeed} from "../contracts/BannsVault.sol";
import {MockUSDT} from "../contracts/test/MockUSDT.sol";
import {MockToken} from "../contracts/test/MockToken.sol";
import {MockRouter, MockFeed} from "../contracts/test/MockDex.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

uint16 constant CAP_BPS = 100;
uint256 constant MAX_AGE = 1 days;

/// @notice A vault trading on a pool through the adapter with a 1% slippage rule, while someone
///         else pushes the pool's price around and the price feed moves and goes stale.
contract PoolUnderPressure is Tools {
    BannsVault public immutable vault;
    PancakeSpotVenue public immutable adapter;
    MockRouter public immutable router;
    MockFeed public immutable feed;
    MockUSDT public immutable usdt;
    MockToken public immutable bnb;
    address public immutable owner;
    address public constant agent = address(0xA6E47);
    address public constant attacker = address(0xBAD);

    /// @notice What the vault should be holding of the token: the sum of every open position.
    uint256 public held;
    uint256 public buys;
    uint256 public sells;

    bytes32[] private _open;
    mapping(bytes32 => uint256) private _amount;
    uint256 private _orders;

    constructor(BannsVault vault_, PancakeSpotVenue adapter_, MockRouter router_, MockFeed feed_, MockUSDT usdt_, MockToken bnb_) {
        vault = vault_;
        adapter = adapter_;
        router = router_;
        feed = feed_;
        usdt = usdt_;
        bnb = bnb_;
        owner = vault_.owner();
    }

    function buy(uint256 margin, uint256 minimum) external {
        margin = _bound(margin, 1e18, 20_000e18);
        uint256 price = uint256(feed.price());
        bool fresh = block.timestamp - feed.updatedAt() <= MAX_AGE;
        bytes32 id = bytes32(++_orders);
        BannsVault.OrderRequest memory o =
            BannsVault.OrderRequest(id, address(adapter), adapter.marketOf(address(bnb)), true, margin, 1, minimum % 3 == 0 ? minimum % 50e18 : 0);
        uint256 before = usdt.balanceOf(address(vault));
        vm.prank(agent);
        try vault.openOrder(o) {} catch {
            return;
        }

        (, uint256 got) = adapter.positions(address(vault), id);
        _open.push(id);
        _amount[id] = got;
        held += got;
        buys += 1;
        // margin is in dollars (18 decimals), the feed has 8: this is what the margin buys at the feed's price.
        uint256 fair = (margin * 1e8) / price;
        if (!fresh) _break("a buy went through on a stale price");
        if (got * 10_000 < fair * (10_000 - CAP_BPS)) _break("a buy filled more than 1% worse than the price feed");
        if (before - usdt.balanceOf(address(vault)) != margin) _break("a buy took something other than the margin");
        if (o.limit != 0 && got < o.limit) _break("a buy filled below the agent's own minimum");
    }

    function sell(uint256 which, bool byOwner) external {
        if (_open.length == 0) return;
        uint256 i = which % _open.length;
        bytes32 id = _open[i];
        uint256 amount = _amount[id];
        uint256 price = uint256(feed.price());
        bool fresh = block.timestamp - feed.updatedAt() <= MAX_AGE;
        uint256 before = usdt.balanceOf(address(vault));
        vm.prank(byOwner ? owner : agent);
        try vault.closeOrder(id) {} catch {
            if (byOwner) _break("the owner could not get out of a position");
            return;
        }

        _open[i] = _open[_open.length - 1];
        _open.pop();
        held -= amount;
        sells += 1;
        uint256 back = usdt.balanceOf(address(vault)) - before;
        uint256 fair = (amount * price) / 1e8;
        if (!byOwner && !fresh) _break("the agent sold on a stale price");
        if (!byOwner && back * 10_000 < fair * (10_000 - CAP_BPS)) _break("the agent sold more than 1% below the price feed");
    }

    /// @dev What the adapter is built to refuse: shorts, leverage, tokens it does not list.
    function askForSomethingElse(uint8 what, uint256 margin) external {
        what = what % 3;
        BannsVault.OrderRequest memory o = BannsVault.OrderRequest(
            bytes32(++_orders),
            address(adapter),
            what == 2 ? adapter.marketOf(address(usdt)) : adapter.marketOf(address(bnb)),
            what != 0,
            _bound(margin, 1e18, 100e18),
            what == 1 ? 2 : 1,
            0
        );
        vm.prank(owner);
        vault.setMarket(address(adapter), o.market, true);
        vm.prank(agent);
        try vault.openOrder(o) {
            _break("the adapter took a short, a leveraged order or an unlisted token");
        } catch {}
    }

    /// @dev Someone trades against the pool to move its price, in either direction.
    function pushThePool(uint256 size, bool up) external {
        IERC20 give = up ? IERC20(address(usdt)) : IERC20(address(bnb));
        uint256 amount = (give.balanceOf(address(router)) * _bound(size, 1, 3000)) / 10_000;
        if (up) usdt.mint(attacker, amount);
        else bnb.mint(attacker, amount);
        address[] memory path = new address[](2);
        path[0] = address(give);
        path[1] = up ? address(bnb) : address(usdt);
        vm.prank(attacker);
        give.approve(address(router), amount);
        vm.prank(attacker);
        router.swapExactTokensForTokens(amount, 0, path, attacker, block.timestamp);
    }

    /// @dev A new price from the feed, within 3% of the last one.
    function feedReports(uint256 move) external {
        uint256 price = uint256(feed.price());
        feed.set(int256((price * _bound(move, 9700, 10_300)) / 10_000));
    }

    function wait(uint256 secs) external {
        vm.warp(block.timestamp + (secs % 6 == 0 ? _bound(secs, 20 hours, 30 hours) : _bound(secs, 1, 2 hours)));
    }
}

contract PancakeVenueTest {
    MockUSDT usdt;
    MockToken bnb;
    MockRouter router;
    MockFeed feed;
    PancakeSpotVenue adapter;
    BannsVault vault;
    PoolUnderPressure h;

    function setUp() public {
        vm.warp(1_800_000_000);
        address owner = vm.addr(OWNER_KEY);
        usdt = new MockUSDT();
        bnb = new MockToken("BNB (mock)", "mBNB");
        router = new MockRouter();
        feed = new MockFeed(450e8);
        usdt.mint(address(router), 4_500_000e18);
        bnb.mint(address(router), 10_000e18);

        address[] memory bases = new address[](1);
        bases[0] = address(bnb);
        adapter = new PancakeSpotVenue(IPancakeRouter(address(router)), usdt, bases);

        vault = new BannsVault(usdt, owner, address(0xA6E47), 20e18, 60e18);
        usdt.mint(address(vault), 1_000_000e18);
        vm.prank(owner);
        vault.setVenue(address(adapter), true);
        bytes32 market = adapter.marketOf(address(bnb));
        vm.prank(owner);
        vault.setSpotMarket(address(adapter), market, address(bnb), IBannsPriceFeed(address(feed)), uint32(MAX_AGE));
        vm.prank(owner);
        vault.setRules(BannsVault.Rules(0, 0, 0, 0, 0, 0, CAP_BPS));

        h = new PoolUnderPressure(vault, adapter, router, feed, usdt, bnb);
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(h);
    }

    function targetSelectors() public view returns (FuzzSelector[] memory targets) {
        bytes4[] memory s = new bytes4[](6);
        s[0] = h.buy.selector;
        s[1] = h.sell.selector;
        s[2] = h.askForSomethingElse.selector;
        s[3] = h.pushThePool.selector;
        s[4] = h.feedReports.selector;
        s[5] = h.wait.selector;
        targets = new FuzzSelector[](1);
        targets[0] = FuzzSelector(address(h), s);
    }

    /// Whatever the pool and the feed do, the agent never fills more than 1% away from the feed,
    /// never on a stale price, and the owner can always sell.
    function invariant_fillsStayInsideTheSlippageRule() public view {
        require(bytes(h.broken()).length == 0, h.broken());
    }

    /// Even for a vault with no slippage rule, the adapter trades only the tokens it lists.
    function testFuzz_unlistedTokenIsRefused(uint256 margin, bool asSpot) public {
        address owner = vm.addr(OWNER_KEY);
        MockToken other = new MockToken("Other", "OTH");
        other.mint(address(router), 1_000_000e18);
        bytes32 market = adapter.marketOf(address(other));
        BannsVault plain = new BannsVault(usdt, owner, address(0xA6E47), 0, 0);
        usdt.mint(address(plain), 1000e18);
        vm.prank(owner);
        plain.setVenue(address(adapter), true);
        vm.prank(owner);
        if (asSpot) plain.setSpotMarket(address(adapter), market, address(other), IBannsPriceFeed(address(feed)), uint32(MAX_AGE));
        else plain.setMarket(address(adapter), market, true);

        vm.prank(address(0xA6E47));
        try plain.openOrder(BannsVault.OrderRequest(bytes32("x"), address(adapter), market, true, 1e18 + (margin % 999e18), 1, 0)) {
            revert("the adapter traded a token it does not list");
        } catch {}
    }

    /// A plain buy at a fresh price fills, and what it bought sits in the vault.
    function test_smallBuyLandsInTheVault() public {
        BannsVault.OrderRequest memory o = BannsVault.OrderRequest(bytes32("small"), address(adapter), adapter.marketOf(address(bnb)), true, 100e18, 1, 0);
        vm.prank(address(0xA6E47));
        vault.openOrder(o);
        (,,,, uint256 held) = vault.orders(bytes32("small"));
        require(held > 0 && bnb.balanceOf(address(vault)) == held, "the bought token is not in the vault");
    }

    /// The vault holds exactly the open positions; the adapter keeps nothing.
    function invariant_vaultHoldsTheOpenPositions() public view {
        require(bnb.balanceOf(address(vault)) == h.held(), "the vault's holdings are not the open positions");
        require(bnb.balanceOf(address(adapter)) == 0, "the adapter kept some of the token");
        require(usdt.balanceOf(address(adapter)) == 0, "the adapter kept some of the stablecoin");
        require(bnb.allowance(address(vault), address(adapter)) == 0, "the adapter may still take the vault's token");
    }
}
