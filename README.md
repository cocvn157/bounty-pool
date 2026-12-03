# BountyPool

**Permissionless Task & Bug Bounty Escrow with Anti-Spam Claim Bond & Reviewer Quorum on Gno.land (`onyx-1` / `gnoland-1`).**

Built as an independent entry for **Gnome Tavern Hackathon | Gno.land** (`https://dorahacks.io/hackathon/gnome-tavern/detail`).

- **Live Workbench (GitHub Pages):** `https://cocvn157.github.io/bounty-pool/`
- **Demo Video (1280x720 MP4):** `https://cdn.jsdelivr.net/gh/cocvn157/bounty-pool@media/bounty-pool-demo.mp4`
- **Realm Path (`onyx-1`):** `gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool`
- **Linux Gno v1.8.0 CI:** [Gno Realm CI Workflow](https://github.com/cocvn157/bounty-pool/actions/workflows/gno-ci.yml)

![BountyPool Workbench Screenshot](./demo/screenshot.png)

---

## Core Architecture

BountyPool ships two synchronized deliverables:

1. **Idiomatic Gno v0.9 Realm (`gno/r/cocvn157/bountypool/`)**
   - `gnomod.toml` — `module = "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool"`, `gno = "0.9"`.
   - `types.gno` — `Bounty`, `BountySlot`, `ReviewVote`, `AuditEntry`, `PoolStats`, and overflow-safe `mulDivBps` / `safeAddInt64` / `safeSubInt64` accounting.
   - `bountypool.gno` — Crossing functions (`PostBounty`, `ClaimBounty`, `SubmitWork`, `VoteReview`, `ExpireStaleClaim`, `ReclaimExpired`, `ClaimPayout`), deterministic `ComputeWorkDigest` SHA-256 verification, zero-dust multi-slot splitting, anti-spam claim-bond locking, block-height claim TTL & bounty expiry TTL, reviewer quorum resolution, stale-claim & failed-review bond slashing (`SlashedTotalUgnot`) with clean slot reopening, and `GetBountyJSON` / `GetPoolStatsJSON`.
   - `render.gno` — Deterministic `gnoweb` `Render(path)` router serving `/`, `bounty/<id>`, `audit`, and `safety`.
   - `bountypool_test.gno` — Gno v1.8.0 unit tests verified on Linux GitHub Actions CI (`gno test -root-dir /tmp/gno -v .`).

2. **Interactive BountyPool Workbench (`src/`)**
   - **Bounty Workbench**: Interactive bounty slot & claim-bond state machine SVG diagram with live TTL countdown bars, `Locked + Claimable + Claimed + Slashed == Deposited` conservation bar, `PostBounty` builder, `ClaimBounty` bond locker, `ComputeWorkDigest` SHA-256 submission, `VoteReview` quorum voting, `ExpireStaleClaim` & `ReclaimExpired` triggers, and CEI `ClaimPayout` pull ledger.
   - **`gnoweb Render(path)` & JSON Explorer**: Live rendered markdown and raw `GetBountyJSON` / `GetPoolStatsJSON` inspector for `:`, `:bounty/<id>`, `:audit`, and `:safety`.
   - **Adversarial Safety Lab**: 6 executable safety vectors (`CodeRealm` EOA boundary, exact claim-bond & role separation, stale claim TTL expiry & 50/50 slash, exclusive lock & hunter-only submission, reviewer quorum sybil/double-vote & reject-reopen slashing, active-work protection on `ReclaimExpired` & zero-dust conservation).
   - **PowerShell `gnokey` CLI & Source Inspector**: Copy-ready `gnokey maketx addpkg`, `maketx call`, and `vm/qrender` / `vm/qeval` commands for `tavern-builder` on `onyx-1`, `test12`, and `gnoland-1`, plus JSON audit proof export.

---

## Security & Conservation Invariants

1. **Zero-Dust Multi-Slot Allocation**: Slots `1..N-1` receive `totalReward / N`, and slot `N` absorbs `totalReward - sum(1..N-1)` so `sum(slotRewards) == totalRewardUgnot` with zero rounding dust.
2. **Anti-Spam Claim Bond & Exclusive Lock**: `ClaimBounty` requires exact `ClaimBondUgnot` attached and rejects Sponsor or appointed Reviewers from claiming slots.
3. **Stale Claim Expiry & Failed-Review Slashing**: `ExpireStaleClaim` (once `ChainHeight > ClaimDeadlineBlk` without `SubmitWork`) or reviewer rejection quorum slashes `ClaimBondLocked` (`SlashedTotalUgnot`) split 50% Sponsor compensation and 50% Treasury Slash Reserve (`SlashedUgnot`), and cleanly reopens the slot as `OPEN`.
4. **Sponsor Expiry Reclamation (`ReclaimExpired`)**: After `ChainHeight > ExpiresAtBlk`, Sponsor can reclaim all `OPEN` un-claimed slots without disturbing active `CLAIMED` or `SUBMITTED` slots.
5. **Strict Ledger Conservation & EOA Pull-Claim CEI**: `Locked + Claimable + Claimed + Slashed == Deposited` is asserted on-chain after every mutation, all mutating functions enforce `cur.Previous().IsUserCall()`, and `ClaimPayout` zeroes claimable state before `banker.NewBanker(banker.BankerTypeRealmSend, cur).SendCoins(...)`.

---

## Local Verification & `onyx-1` Deployment

```powershell
npm.cmd install
npm.cmd run typecheck   # tsc --noEmit (0 errors)
npm.cmd test            # 50 Vitest unit & UI tests
npm.cmd run build       # Vite production build -> dist/
```

```powershell
# Deploy BountyPool realm to onyx-1
gnokey maketx addpkg `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool" `
  -pkgdir ".\gno\r\cocvn157\bountypool" `
  -max-deposit "50000000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

---

## License

[MIT](./LICENSE) — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`)
