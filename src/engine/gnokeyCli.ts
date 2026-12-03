export type GnoNetworkKey = 'onyx-1' | 'test-latest' | 'gnoland-1';

export interface GnoNetworkPreset {
  key: GnoNetworkKey;
  label: string;
  chainId: string;
  rpc: string;
  faucetUrl: string;
  pkgPath: string;
}

export const BUILDER_ADDRESS = 'g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4';
export const BUILDER_KEY_NAME = 'tavern-builder';

export const GNO_NETWORK_PRESETS: Record<GnoNetworkKey, GnoNetworkPreset> = {
  'onyx-1': {
    key: 'onyx-1',
    label: 'Onyx Testnet (onyx-1)',
    chainId: 'onyx-1',
    rpc: 'https://rpc.onyx.testnets.gno.land:443',
    faucetUrl: 'https://faucet.gno.land',
    pkgPath: `gno.land/r/${BUILDER_ADDRESS}/bountypool`,
  },
  'test-latest': {
    key: 'test-latest',
    label: 'Gno Staging (test12 / latest)',
    chainId: 'test12',
    rpc: 'https://rpc.test12.testnets.gno.land:443',
    faucetUrl: 'https://faucet.gno.land',
    pkgPath: `gno.land/r/${BUILDER_ADDRESS}/bountypool`,
  },
  'gnoland-1': {
    key: 'gnoland-1',
    label: 'Gno.land Mainnet (gnoland-1)',
    chainId: 'gnoland-1',
    rpc: 'https://rpc.gno.land:443',
    faucetUrl: 'https://gno.land',
    pkgPath: `gno.land/r/${BUILDER_ADDRESS}/bountypool`,
  },
};

export interface GnokeyCommands {
  addpkgPs: string;
  postBountyPs: string;
  claimBountyPs: string;
  submitWorkPs: string;
  voteReviewPs: string;
  expireStaleClaimPs: string;
  reclaimExpiredPs: string;
  claimPayoutPs: string;
  qrenderPs: string;
  qevalJsonPs: string;
  qevalStatsPs: string;
}

export function buildGnokeyCommands(
  network: GnoNetworkKey,
  keyName = BUILDER_KEY_NAME,
  bountyId = 1,
  slotIdx = 1,
  workHashHex = '6b2f90d4a8c17e30a452d3c8e7f1a9b0c2d4e6f80123456789abcdef01234567',
  totalRewardUgnot = 900000,
  claimBondUgnot = 50000,
): GnokeyCommands {
  const net = GNO_NETWORK_PRESETS[network];
  const flags = `-gas-fee 100000ugnot -gas-wanted 8000000 -chainid "${net.chainId}" -remote "${net.rpc}"`;
  const revs =
    'g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec,g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4,g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm';

  const addpkgPs = [
    `gnokey maketx addpkg \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -pkgdir ".\\gno\\r\\cocvn157\\bountypool" \``,
    `  -max-deposit "50000000ugnot" \``,
    `  ${flags} \``,
    `  ${keyName}`,
  ].join('\n');

  const postBountyPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "PostBounty" \``,
    `  -args "Fix AVL Iterator Cursor Edge Case" \``,
    `  -args "https://github.com/cocvn157/bounty-pool/issues/1" \``,
    `  -args "${revs}" \``,
    `  -args "2" -args "3" -args "${claimBondUgnot}" -args "20" -args "120" \``,
    `  -send "${totalRewardUgnot}ugnot" \``,
    `  ${flags} \``,
    `  ${keyName}`,
  ].join('\n');

  const claimBountyPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "ClaimBounty" \``,
    `  -args "${bountyId}" -args "${slotIdx}" \``,
    `  -send "${claimBondUgnot}ugnot" \``,
    `  ${flags} \``,
    `  hunter-key`,
  ].join('\n');

  const submitWorkPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "SubmitWork" \``,
    `  -args "${bountyId}" -args "${slotIdx}" \``,
    `  -args "${workHashHex}" \``,
    `  -args "https://github.com/cocvn157/bounty-pool/pull/10" \``,
    `  ${flags} \``,
    `  hunter-key`,
  ].join('\n');

  const voteReviewPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "VoteReview" \``,
    `  -args "${bountyId}" -args "${slotIdx}" \``,
    `  -args "true" \``,
    `  -args "Verified PR commit and deterministic test output" \``,
    `  ${flags} \``,
    `  reviewer-key`,
  ].join('\n');

  const expireStaleClaimPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "ExpireStaleClaim" \``,
    `  -args "${bountyId}" -args "${slotIdx}" \``,
    `  ${flags} \``,
    `  ${keyName}`,
  ].join('\n');

  const reclaimExpiredPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "ReclaimExpired" \``,
    `  -args "${bountyId}" \``,
    `  ${flags} \``,
    `  ${keyName}`,
  ].join('\n');

  const claimPayoutPs = [
    `gnokey maketx call \``,
    `  -pkgpath "${net.pkgPath}" \``,
    `  -func "ClaimPayout" \``,
    `  -args "${bountyId}" \``,
    `  ${flags} \``,
    `  hunter-key`,
  ].join('\n');

  const qrenderPs = `gnokey query -remote "${net.rpc}" vm/qrender -data "${net.pkgPath}:bounty/${bountyId}"`;
  const qevalJsonPs = `gnokey query -remote "${net.rpc}" vm/qeval -data "${net.pkgPath}.GetBountyJSON(${bountyId})"`;
  const qevalStatsPs = `gnokey query -remote "${net.rpc}" vm/qeval -data "${net.pkgPath}.GetPoolStatsJSON()"`;

  return {
    addpkgPs,
    postBountyPs,
    claimBountyPs,
    submitWorkPs,
    voteReviewPs,
    expireStaleClaimPs,
    reclaimExpiredPs,
    claimPayoutPs,
    qrenderPs,
    qevalJsonPs,
    qevalStatsPs,
  };
}
