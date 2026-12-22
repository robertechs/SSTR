# SSTR creator fees

The website reads order history. A separate, always-on Node process watches one Solana mainnet creator. It runs even when nobody has the Orders page open. Use a dedicated Supabase project and one worker instance. No schema changes to the existing Neon ledger are needed.

## Setup

1. Run [sql/creator-fees.sql](sql/creator-fees.sql) once in the Supabase SQL Editor. Keep the Data API enabled for the public schema. The script creates the restricted order table and a separate public feed.
2. Set the two public values below on the website, then redeploy it. The server reads the same settings from the local environment during development.
3. On the worker host, use Node 22 or 24. Put the worker settings below in the hosting service's secrets or a local, untracked `.env` at the repo root. For a local file, restrict access with `chmod 600 .env`. Never commit secrets, paste them in a ticket, or give the site a signing key.

**Website**

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

**Worker**

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
RPC_URL=https://mainnet.helius-rpc.com/?api-key=...
DEV_WALLET=YOUR_BASE58_64_BYTE_SOLANA_KEYPAIR
# Set this to include unswept SOL fees on this coin's curve and canonical pool.
# PUMP_MINT=YOUR_TOKEN_MINT
```

Get the secret and publishable keys from the Supabase project's API Keys settings. The worker only accepts the newer secret key format. The signing wallet pays network fees and any required rent separately. Keep a SOL reserve in it. Disable the old deposit watcher with `SSTR_WALLET_WATCH=0` if it was previously running for this address, including on other machines.

4. From the repo root run the following checks.

```sh
npm ci
npm test
npm run fees:check
```

The check reads the mainnet genesis hash, current active order, wallet fee vaults, optional mint and Coinbase spot price. Verify the printed creator address and amounts. It sends no transaction. Open `/api/fee-orders` on the site and check that it returns `"enabled":true`.

5. Set the start command for a persistent worker service to `npm run fees` with automatic restart. This **enables real mainnet transactions immediately**. Use `npm start` separately for the local site. A Vercel page request does not run the worker.

## What gets paid

The worker checks roughly every five seconds. It combines direct Pump.fun SOL above rent and PumpSwap WSOL in the creator's vaults across all coins. The optional mint adds that coin's unswept SOL buckets. It does not restrict the wallet-wide vaults to a single coin. Non-SOL quotes, holder rewards and third-party fee-sharing distributions are outside this flow.

The trigger uses the unrounded Coinbase SOL/USD spot price. At $252 or more the worker claims once and sends the full finalized claim to one fresh wallet, including any fees added before execution. It uses the claim transaction's vault movements to determine the amount. Existing wallet funds and other deposits are excluded. The temporary WSOL account closes inside the claim transaction. The transfer waits for the claim to finalize, so the whole process can take longer than five seconds.

**Key custody** — The destination's private key is stored unencrypted as a 64-element Solana keypair byte array in `public.sstr_fee_orders.private_key`. Anyone with database administrator access, privileged backups or the worker's secret key can spend those wallets. Restrict access and protect backups. The worker reconstructs the public address from the saved key before signing. The public feed contains no private keys or signed payloads. The latest 25 orders appear under Orders → Live Fee Conversion. Solscan links refer to the finalized funding transfers. A transfer does not count as a bond or hat purchase.

## Recovery

Stop the worker before manual intervention. Inspect the order without printing key material.

```sql
select id, stage, creator, destination, claimed_lamports, claim_signature,
       transfer_signature, last_valid_height, created_at, funded_at
from public.sstr_fee_orders order by id desc limit 10;
```

- If RPC, Coinbase or database access fails, the worker backs off and retries. After a restart it checks the stored signature and can rebroadcast the same signed bytes. A failed claim releases the order slot. A saved wallet in `ready` is reused.
- For `claim_review` or `transfer_review`, the blockhash expired without a known result. History checks continue. Check the recorded signature using an archival RPC and Solscan. Leave the order locked while the outcome is unclear. Never assume a timeout means failure.
- A finalized `transfer_failed` holds the order for review. After independently verifying failure and fixing the cause, reset only that row to `ready` and clear `transfer_signature`. Retain the original keypair and claim. Restart the worker.
- Never delete wallet rows or start another worker with a different database for the same creator.
