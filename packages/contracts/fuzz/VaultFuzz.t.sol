// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {vm, OWNER_KEY, Tools} from "./Vm.sol";
import {BannsVault} from "../contracts/BannsVault.sol";
import {MockUSDT} from "../contracts/test/MockUSDT.sol";
import {MockVenue} from "../contracts/test/MockVenue.sol";

/// @notice One-shot properties, each tried with a thousand random inputs.
contract VaultFuzzTest is Tools {
    bytes32 constant ETH = keccak256("ETH-USD");
    address constant agent = address(0xA6E47);
    address constant attacker = address(0xBAD);
    address constant cafe = address(0xCAFE);

    MockUSDT token;
    MockVenue venue;
    BannsVault vault;
    address owner;

    function setUp() public {
        vm.warp(1_800_000_000);
        owner = vm.addr(OWNER_KEY);
        token = new MockUSDT();
        venue = new MockVenue(token);
        vault = new BannsVault(token, owner, agent, 20e18, 60e18);
        token.mint(address(vault), 10_000e18);
        token.mint(address(venue), 1_000_000e18);
        vm.prank(owner);
        vault.setMerchant(cafe, true);
        vm.prank(owner);
        vault.setVenue(address(venue), true);
        vm.prank(owner);
        vault.setMarket(address(venue), ETH, true);
    }

    /// Any change of rules either is at least as strict on every rule and applies at once, or
    /// changes nothing for a full day.
    function testFuzz_looserRulesAlwaysWait(uint256[7] calldata first, uint256[7] calldata second, uint256 early) public {
        BannsVault.Rules memory a = _someRules(first);
        BannsVault.Rules memory b = _someRules(second);
        vm.prank(owner);
        vault.setRules(a);
        require(_same(_rules(), a), "the first rules did not apply");

        vm.prank(owner);
        vault.setRules(b);
        if (_atLeastAsStrict(b, a)) {
            require(_same(_rules(), b), "stricter rules did not apply at once");
            return;
        }
        // A mixed change takes its stricter half at once: nothing looser than the old rules applies,
        // and every limit is already at least as tight as the new rules ask (a moved quiet window waits).
        BannsVault.Rules memory now_ = _rules();
        require(_atLeastAsStrict(now_, a), "looser rules applied at once");
        require(_limitsAtLeastAsStrict(now_, b), "the stricter half did not apply at once");
        vm.warp(block.timestamp + _bound(early, 0, 1 days - 1));
        try vault.applyRules() {
            revert("looser rules applied before a day had passed");
        } catch {}
        require(_same(_rules(), now_), "the rules changed during the wait");
        vm.warp(block.timestamp + 1 days);
        vault.applyRules();
        require(_same(_rules(), b), "the queued rules did not apply after the wait");
    }

    /// A raise of either limit waits a full day; a cut applies at once, also when the other limit is raised.
    function testFuzz_higherLimitsAlwaysWait(uint256 perTx, uint256 daily, uint256 early, uint256 amount) public {
        perTx = _bound(perTx, 0, 1000e18);
        daily = _bound(daily, 0, 3000e18);
        vm.prank(owner);
        vault.setPolicy(perTx, daily);
        if (perTx <= 20e18 && daily <= 60e18) {
            require(vault.perTxLimit() == perTx && vault.dailyLimit() == daily, "a cut did not apply at once");
            return;
        }
        uint256 perTxNow = perTx < 20e18 ? perTx : 20e18;
        uint256 dailyNow = daily < 60e18 ? daily : 60e18;
        require(vault.perTxLimit() == perTxNow && vault.dailyLimit() == dailyNow, "a raise applied at once");
        vm.warp(block.timestamp + _bound(early, 0, 1 days - 1));
        try vault.applyPolicy() {
            revert("a raise applied before a day had passed");
        } catch {}
        vm.prank(agent);
        try vault.spendAutonomous(cafe, _bound(amount, 20e18 + 1, 1000e18), bytes32(0)) {
            revert("a payment over the old limit went through during the wait");
        } catch {}
        vm.warp(block.timestamp + 1 days);
        vault.applyPolicy();
        require(vault.perTxLimit() == perTx && vault.dailyLimit() == daily, "the queued limits did not apply after the wait");
    }

    /// `attempt` lets through exactly what a direct call would, moves exactly the same money, and
    /// counts a refusal exactly when the direct call would have reverted. (The one call it treats
    /// differently is `attempt` itself, which cannot be nested; the Hardhat tests cover that.)
    function testFuzz_attemptDecidesLikeADirectCall(uint8 kind, uint256 x, uint256 y, bool frozen, bool lossFirst) public {
        vm.prank(owner);
        vault.setRules(BannsVault.Rules(30 minutes, 5, 0, 0, 500e18, 300e18, 0));
        if (lossFirst) {
            vm.prank(agent);
            vault.openOrder(BannsVault.OrderRequest(bytes32("first"), address(venue), ETH, true, 100e18, 2, 0));
            venue.settle(bytes32("first"), 60e18);
            vm.prank(agent);
            vault.closeOrder(bytes32("first"));
        }
        if (frozen) {
            vm.prank(owner);
            vault.setPaused(true);
        }
        bytes memory call = _someCall(kind, x, y);

        uint256 snap = vm.snapshotState();
        vm.prank(agent);
        (bool direct,) = address(vault).call(call);
        bytes32 afterDirect = _fingerprint();
        vm.revertToState(snap);

        uint64 refusalsBefore = vault.refusals();
        vm.prank(agent);
        bool through = vault.attempt(call);
        require(through == direct, "attempt and a direct call disagreed");
        require(_fingerprint() == afterDirect, "attempt left the vault in a different state");
        require(vault.refusals() == refusalsBefore + (direct ? 0 : 1), "the refusal was not counted exactly once");
    }

    /// An approval pays the signed payee, up to the signed cap, inside the signed window, once.
    function testFuzz_approvalPaysOnlyWhatWasSigned(uint256 max, uint256 amount, uint64 wait, uint8 tamper, address other) public {
        max = _bound(max, 1e18, 500e18);
        amount = _bound(amount, 0, 600e18);
        BannsVault.Bann memory signed =
            BannsVault.Bann(bytes32("one"), cafe, max, uint64(block.timestamp), uint64(block.timestamp + 1 hours), bytes32("intent"));
        bytes memory sig = _sign(vault.bannDigest(signed));

        BannsVault.Bann memory sent =
            BannsVault.Bann(signed.id, signed.payee, signed.maxAmount, signed.validAfter, signed.validUntil, signed.intentHash);
        tamper = tamper % 5;
        if (tamper == 1 && other != cafe) sent.payee = other;
        else if (tamper == 2) sent.maxAmount = max + 1e18;
        else if (tamper == 3) sent.validUntil = signed.validUntil + 1 days;
        else if (tamper == 4) sent.id = bytes32("two");
        else tamper = 0;

        vm.warp(block.timestamp + _bound(wait, 0, 2 hours));
        bool inWindow = block.timestamp <= signed.validUntil;
        vm.prank(agent);
        try vault.spendWithBann(sent, sig, amount) {
            require(tamper == 0, "a changed approval paid out");
            require(amount <= max, "an approval paid out more than its cap");
            require(inWindow, "an approval paid out after it expired");
            require(token.balanceOf(cafe) == amount, "the payee did not get the amount");
        } catch {
            require(tamper != 0 || amount > max || !inWindow, "a valid approval was refused");
            return;
        }
        vm.prank(agent);
        try vault.spendWithBann(sent, sig, 0) {
            revert("an approval was used twice");
        } catch {}
    }

    /// However a day's payments are split, each is at most the per-payment limit and together
    /// they are at most the daily limit. The next day starts again from zero.
    function testFuzz_pocketMoneyStopsAtTheLimits(uint256[12] calldata amounts, uint256 gap) public {
        uint256 midnight = (block.timestamp / 1 days + 1) * 1 days;
        gap = _bound(gap, 0, (midnight - block.timestamp - 1) / 12);
        uint256 paid;
        for (uint256 i = 0; i < 12; i++) {
            uint256 amount = _bound(amounts[i], 0, 30e18);
            bool fits = amount <= 20e18 && paid + amount <= 60e18;
            vm.prank(agent);
            try vault.spendAutonomous(cafe, amount, bytes32(0)) {
                require(fits, "a payment over a limit went through");
                paid += amount;
            } catch {
                require(!fits, "a payment inside both limits was refused");
            }
            vm.warp(block.timestamp + gap);
        }
        require(token.balanceOf(cafe) == paid && paid <= 60e18, "more than the daily limit left in one day");

        vm.warp(midnight);
        vm.prank(agent);
        vault.spendAutonomous(cafe, 20e18, bytes32(0));
    }

    /// Once the loss the vault measured today reaches the limit, no new order goes out until the
    /// next day, and below the limit orders still go out.
    function testFuzz_dailyLossLimitStopsTheDay(uint256 margin, uint256 worthBps, uint256 later) public {
        vm.prank(owner);
        vault.setRules(BannsVault.Rules(0, 0, 0, 0, 0, 100e18, 0));
        margin = _bound(margin, 1e18, 400e18);
        uint256 worth = (margin * _bound(worthBps, 0, 12_000)) / 10_000;
        _open("a", margin);
        venue.settle(bytes32("a"), worth);
        vm.prank(agent);
        vault.closeOrder(bytes32("a"));
        uint256 loss = worth < margin ? margin - worth : 0;
        require(vault.lossToday() == loss, "the vault measured a different loss");

        uint256 midnight = (block.timestamp / 1 days + 1) * 1 days;
        vm.warp(block.timestamp + _bound(later, 0, midnight - block.timestamp - 1));
        if (_open("b", 1e18)) require(loss < 100e18, "an order went out after the day's loss limit");
        else require(loss >= 100e18, "an order was refused below the day's loss limit");

        vm.warp(midnight);
        require(_open("c", 1e18), "the limit did not reset on the next day");
    }

    // ------------------------------------------------------------ helpers

    function _open(bytes32 id, uint256 margin) private returns (bool ok) {
        vm.prank(agent);
        try vault.openOrder(BannsVault.OrderRequest(id, address(venue), ETH, true, margin, 1, 0)) {
            ok = true;
        } catch {}
    }


    function _someCall(uint8 kind, uint256 x, uint256 y) private view returns (bytes memory) {
        kind = kind % 9;
        if (kind == 0) return abi.encodeCall(vault.spendAutonomous, (x % 2 == 0 ? cafe : attacker, _bound(y, 0, 80e18), bytes32(0)));
        if (kind == 1) {
            return abi.encodeCall(
                vault.openOrder,
                (BannsVault.OrderRequest(bytes32("second"), address(venue), x % 4 == 0 ? bytes32("DOGE") : ETH, true, _bound(y, 0, 700e18), uint16(x % 9), 0))
            );
        }
        if (kind == 2) return abi.encodeCall(vault.closeOrder, (x % 2 == 0 ? bytes32("first") : bytes32("none")));
        if (kind == 3) return abi.encodeCall(vault.withdraw, (attacker, y));
        if (kind == 4) return abi.encodeCall(vault.setPolicy, (x, y));
        if (kind == 5) return abi.encodeCall(vault.setRules, (BannsVault.Rules(0, 0, 0, 0, 0, 0, 0)));
        if (kind == 6) return abi.encodeCall(vault.anchorAudit, (bytes32(x), uint64(y)));
        if (kind == 7) return abi.encodeCall(vault.revokeBann, (bytes32(x)));
        return abi.encodePacked(bytes4(uint32(x)), y);
    }

    /// @dev Everything about the vault that a call could change, except the refusal count.
    function _fingerprint() private view returns (bytes32) {
        return keccak256(abi.encode(_money(), _settings(), _orderState(bytes32("first")), _orderState(bytes32("second"))));
    }

    function _money() private view returns (bytes32) {
        return keccak256(
            abi.encode(
                token.balanceOf(address(vault)),
                token.balanceOf(cafe),
                token.balanceOf(attacker),
                token.balanceOf(address(venue)),
                vault.spentToday(),
                vault.lossToday(),
                vault.cooldownUntil()
            )
        );
    }

    function _settings() private view returns (bytes32) {
        return keccak256(
            abi.encode(
                vault.perTxLimit(),
                vault.dailyLimit(),
                vault.pendingPolicyAt(),
                vault.pendingRulesAt(),
                vault.owner(),
                vault.agent(),
                vault.paused(),
                keccak256(abi.encode(_rules()))
            )
        );
    }

    function _orderState(bytes32 id) private view returns (bytes32) {
        (address at, uint256 margin, bool open,,) = vault.orders(id);
        return keccak256(abi.encode(at, margin, open));
    }

    function _someRules(uint256[7] calldata seed) private pure returns (BannsVault.Rules memory r) {
        bool quiet = seed[2] % 3 == 0;
        r = BannsVault.Rules({
            cooldown: uint32(_bound(seed[0], 0, 4) * 15 minutes),
            maxLeverage: uint16(_bound(seed[1], 0, 4) * 5),
            quietStart: quiet ? uint16(_bound(seed[2], 0, 1439)) : 0,
            quietEnd: quiet ? uint16(_bound(seed[3], 0, 1439)) : 0,
            maxMargin: _bound(seed[4], 0, 4) * 250e18,
            dailyLoss: _bound(seed[5], 0, 4) * 150e18,
            maxSlippageBps: uint16(_bound(seed[6], 0, 4) * 50)
        });
    }

    function _atLeastAsStrict(BannsVault.Rules memory n, BannsVault.Rules memory o) private pure returns (bool) {
        if (n.cooldown < o.cooldown) return false;
        if (o.quietStart != o.quietEnd && (n.quietStart != o.quietStart || n.quietEnd != o.quietEnd)) return false;
        return _capHeld(n.maxLeverage, o.maxLeverage) && _capHeld(n.maxMargin, o.maxMargin) && _capHeld(n.dailyLoss, o.dailyLoss)
            && _capHeld(n.maxSlippageBps, o.maxSlippageBps);
    }

    function _limitsAtLeastAsStrict(BannsVault.Rules memory n, BannsVault.Rules memory o) private pure returns (bool) {
        return n.cooldown >= o.cooldown && _capHeld(n.maxLeverage, o.maxLeverage) && _capHeld(n.maxMargin, o.maxMargin)
            && _capHeld(n.dailyLoss, o.dailyLoss) && _capHeld(n.maxSlippageBps, o.maxSlippageBps);
    }

    function _capHeld(uint256 n, uint256 o) private pure returns (bool) {
        return o == 0 || (n != 0 && n <= o);
    }

    function _same(BannsVault.Rules memory a, BannsVault.Rules memory b) private pure returns (bool) {
        return keccak256(abi.encode(a)) == keccak256(abi.encode(b));
    }

    function _rules() private view returns (BannsVault.Rules memory r) {
        (r.cooldown, r.maxLeverage, r.quietStart, r.quietEnd, r.maxMargin, r.dailyLoss, r.maxSlippageBps) = vault.rules();
    }
}
