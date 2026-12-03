# DoraHacks Submission — BountyPool (Gnome Tavern Hackathon | Gno.land)

- **Project Name:** BountyPool
- **Tagline:** Permissionless task and bug bounty escrow realm on Gno.land with anti-spam claim bonds, exclusive block-height claim TTLs, reviewer quorum payouts, stale-claim bond slashing, and strict ledger conservation.
- **GitHub Repository:** `https://github.com/cocvn157/bounty-pool`
- **Live Interactive Workbench:** `https://cocvn157.github.io/bounty-pool/`
- **Demo Video (MP4):** `https://cdn.jsdelivr.net/gh/cocvn157/bounty-pool@media/bounty-pool-demo.mp4`
- **Gno.land Realm Path (`onyx-1`):** `gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool`
- **Builder Key:** `g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4` (`@cocvn157`)
- **License:** MIT (`2026 Luu Quoc Trung (@cocvn157)`)

---

## Problem & Solution

Open-source bug and task bounty boards break in two common ways: drive-by claim squatters lock tasks indefinitely without delivering code, or sponsors pull funds away from hunters who have already submitted deliverables awaiting review.

**BountyPool** solves both on Gno.land v0.9 with a deterministic claim-bond & reviewer-quorum state machine:
1. **Multi-Slot & Single-Slot Funded Escrow (`PostBounty`)**: Sponsors lock `totalRewardUgnot` across `1..12` slots with zero rounding dust, an appointed reviewer set + strict majority quorum, `ClaimBondUgnot`, `ClaimTTLBlocks`, and `BountyTTLBlocks`.
2. **Anti-Spam Claim Bond & Exclusive Lock (`ClaimBounty`, `SubmitWork`)**: Hunters acquire an exclusive slot lock by attaching exact `ClaimBondUgnot`, then submit a canonical `ComputeWorkDigest` SHA-256 PR/deliverable hash before `ClaimDeadlineBlk`.
3. **Reviewer Quorum & Pull Payouts (`VoteReview`, `ClaimPayout`)**: Appointed reviewers vote once per submission. Reaching approval quorum unlocks `Reward + ClaimBond` for `ClaimPayout` using strict Checks-Effects-Interactions.
4. **Stale Claim Expiry & Failed-Review Slashing (`ExpireStaleClaim`, `ReclaimExpired`)**:
   - Expired unsubmitted claims (`ChainHeight > ClaimDeadlineBlk`) or reviewer-rejected submissions slash `ClaimBondLocked` (`SlashedTotalUgnot` split 50% Sponsor compensation / 50% Treasury Slash Reserve) and cleanly reopen the slot as `OPEN`.
   - After `BountyTTLBlocks` expires, Sponsor calls `ReclaimExpired` to recover remaining `OPEN` slots without touching active `CLAIMED` or `SUBMITTED` slots, preserving `Locked + Claimable + Claimed + Slashed == Deposited` at every block.
5. **Verification & Workbench**:
   - Linux GitHub Actions CI building Gno `v1.8.0` and running `gno test -root-dir /tmp/gno -v .`.
   - Cool mineral-paper & indigo-ink workbench with interactive slot & claim-bond SVG diagram, `gnoweb Render(path)` & `GetBountyJSON` explorer, 6-vector Adversarial Safety Lab, `50` Vitest tests, `tsc --noEmit` 0 errors, and copy-ready PowerShell `gnokey` commands for `onyx-1`.

---

## Exact `onyx-1` Deployment Commands (`tavern-builder`)

```powershell
gnokey maketx addpkg `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool" `
  -pkgdir ".\gno\r\cocvn157\bountypool" `
  -max-deposit "50000000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool" `
  -func "PostBounty" `
  -args "Fix AVL Iterator Cursor Edge Case" `
  -args "https://github.com/cocvn157/bounty-pool/issues/1" `
  -args "g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec,g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4,g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm" `
  -args "2" -args "3" -args "50000" -args "20" -args "120" `
  -send "900000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 8000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```
