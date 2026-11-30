# oecd-irc482-transfer-pricing-iqr-cli

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-brightgreen.svg)](package.json)
[![Tests: 42 Passing](https://img.shields.io/badge/Tests-42%20passing-brightgreen.svg)](test/engine.test.mjs)

A zero-dependency, 100% offline Node.js CLI & ESM library (`transferprice`) for multinational CFOs, international tax directors, controllers, and transfer pricing analysts modeling **IRC §482 & OECD Interquartile Range (IQR) benchmarks**, **automatic Median True-Up & IRC §6662(e)/(h) penalty exposure**, **OECD Chapter VII / IRS SCM management fee pools**, **balanced `$0.00` intercompany & eliminating journal entries**, and **22-jurisdiction documentation & CbCR thresholds** — with **zero comparable sets, intercompany agreements, or subsidiary trial balances ever leaving your machine**:

1. **Exact `Treas. Reg. §1.482-1(e)(2)(iii)(C)` Interquartile Range (IQR):** Pure integer-cent 3-year weighted average PLI math across **Net Cost Plus (`NCP`)**, **Operating Margin (`OM`)**, **Berry Ratio (`BERRY`)**, and **Resale Price Gross Margin (`RPM`)**. Implements the exact IRS `k = n * p` rule (average `x_k` and `x_{k+1}` when `k` is an integer; otherwise `x_{ceil(k)}`) rather than Excel `PERCENTILE.INC` linear interpolation, and reports Excel drift diagnostics alongside `Q1` (25th), `Median` (50th), `Q3` (75th), Full Range (`Min`/`Max`), Arithmetic Mean, and IQR Spread.
2. **Arm's-Length Verdict, `§482` Median True-Up, `§6662(e)/(h)` Penalties & Pillar One Amount B:** Classifies the tested party (`IN_RANGE` / `BELOW_Q1` / `ABOVE_Q3`), computes the exact `Treas. Reg. §1.482-1(e)(3)` **Median True-Up** dollar adjustment (plus extra snap-back cost vs. nearest quartile), runs **IRC §6662(e) `20%`** (lesser of `$5M` or `10%` of gross receipts, or `<=50% / >=200%` transactional ratio) and **IRC §6662(h) `40%`** (lesser of `$20M` or `20%` of gross receipts, or `<=25% / >=400%` ratio) valuation misstatement checks with `§6662(e)(3)(B)` contemporaneous documentation toggle, and evaluates **OECD Pillar One Amount B** baseline wholesale distributor scoping (`3%–30%` OpEx-to-Sales band).
3. **OECD Chapter VII / IRS SCM Management Fee Pool Allocator & 3 Balanced `$0.00` JEs:** Carves out **`0%` Shareholder / Stewardship Costs** (`OECD ¶7.9–7.10`, `Treas. Reg. §1.482-9(l)(3)(iv)`), separates **Direct** vs. **Indirect** cost pools, allocates indirect costs across `HEADCOUNT`, `REVENUE`, or `ASSETS` via largest-remainder integer-cent math guaranteeing **`$0.00` pool tie-out drift**, compares **OECD `5%` LVAIGS Safe Harbor** vs. **IRS `0%` Services Cost Method (SCM)** vs. custom markup, retains the parent's own share internally at `0%` markup, and produces **3 balanced `$0.00` journal entries** (JE #1 Parent Billing, JE #2 Foreign Subsidiaries Accrual, JE #3 Consolidation Elimination).
4. **22-Jurisdiction Documentation & CbCR Matrix (`€750M` / `$850M` FX Cliff Detector):** Evaluates CbCR, Master File, Local File, return forms, and penalty exposure across **22 jurisdictions** (`US`, `DE §90 AO`, `GB`, `FR`, `ES`, `NL`, `IE`, `CA T106`, `AU`, `SG`, `IN 3CEB`, `JP`, `BR 14.596/2023`, `CN`, `MX`, `IT`, `CH`, `KR`, `LU`, `BE`, `SE`, `PL`), flags the **OECD `€750M` vs. IRS `$850M` Form 8975 EUR/USD FX secondary-filing cliff** (e.g., `$830M @ 1.08 EUR/USD = €768.5M`), and quantifies **IRS Form 5472 (`$25,000`/form)** and **Form 5471 (`$10,000`/form)** failure penalties.
5. **CI / Audit Guardrails:** Exit code `2` triggers for automated close checks (`--fail-out-of-range`, `--fail-on-6662`, `--fail-on-cbcr`) plus structured `--json`, `--csv`, and Markdown output.

> **Prefer an interactive browser-local IRC §482 & OECD Transfer Pricing Workbench with live comparable editing, interactive IQR box-plot visualization, management fee pool modeling, Excel (`.xlsx`) audit workpapers, and PDF benchmark packets (zero financial data uploaded to any server)?**
> Use **[TransferPricingSheet (`https://transferprice.hanzilla.co`)](https://transferprice.hanzilla.co)** · Explore the full offline finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.

## Quickstart

Requires Node.js `>= 18.0.0` (zero runtime dependencies — no `npm install` needed).

```bash
# 1. Run built-in $28.5M US SaaS + EU/India R&D Cost-Plus demo (Full Report)
node bin/cli.mjs --demo

# 2. Structured JSON or CSV output
node bin/cli.mjs --demo --json
node bin/cli.mjs iqr --demo --csv -o out/iqr-benchmark.csv

# 3. Run focused subcommands & PLI / markup / allocation key overrides
node bin/cli.mjs iqr --input samples/us-importer-asia-rpm-48m.json --pli berry
node bin/cli.mjs mgmt-fee --demo --markup scm --alloc-key revenue
node bin/cli.mjs thresholds --input samples/cbcr-fx-cliff-830m.json

# 4. Run CI / audit guardrails (exit code 2 on trigger)
node bin/cli.mjs --demo --fail-out-of-range
node bin/cli.mjs --input samples/global-ecom-cbcr-920m.json --fail-on-6662
node bin/cli.mjs thresholds --input samples/cbcr-fx-cliff-830m.json --fail-on-cbcr

# 5. Export a starter study JSON template
node bin/cli.mjs sample --preset us_saas_eu_india > my-tp-study.json

# 6. Show all flags and options
node bin/cli.mjs --help
```

## Verified Example Output (`transferprice --demo`)

### 1. Treas. Reg. §1.482-1(e)(2)(iii)(C) IQR, Median True-Up & §6662 Risk

```markdown
# IRC §482 / OECD Interquartile Range (IQR) Benchmark — CloudScale India R&D Pvt Ltd

- **Group:** CloudScale Holdings Group | **Fiscal Year:** FY 2025 | **PLI:** Net Cost Plus (NCP / FCMU) (`Operating Profit ÷ Total Costs (COGS + OpEx)`)
- **Treas. Reg. §1.482-1(e)(2)(iii)(C) IQR (8 Included Comparables):** Min **5.10%** | **Q1 (25th): 6.20%** | **Median (50th): 8.50%** | **Q3 (75th): 11.40%** | Max **13.50%** | Mean **8.85%** | IQR Spread **5.20%**
- **Audit Note (Excel `PERCENTILE.INC` Drift):** Excel linear interpolation would produce Q1 6.40% / Median 8.50% / Q3 11.15% (not IRS §1.482 compliant).

| Metric | Value | Notes |
| --- | ---: | --- |
| Tested Party Actual PLI | **4.50%** | Rev $3,135,000 · COGS $2,100,000 · OpEx $900,000 · OP $135,000 |
| Arm's-Length Verdict | **BELOW_Q1** | Statutory IQR band: [6.20%, 11.40%] |
| IRC §482 Median True-Up | **+$120,000.00** | Treas. Reg. §1.482-1(e)(3) snaps out-of-range results to 50th Median (8.50%); extra snap vs. nearest quartile: $69,000.00 |
| IRC §6662 Penalty Tier | **LOW** | Net §482 Adj: $120,000.00 vs. 20% limit $2,850,000 / 40% limit $5,700,000 |
| Est. Tax & Active §6662 Exposure | **$25,200.00** tax · **$0.00** penalty | Contemporaneous §6662(e)(3)(B) Docs: NO |
| OECD Pillar One Amount B | **OUT OF SCOPE** | OpEx/Sales: 28.7% (3%–30% band) · Entity is not flagged as a baseline wholesale distributor of tangible goods. |
```

### 2. OECD Chapter VII Management Fee Pool (`$0.00` Tie-Out) & Balanced Eliminating JEs

```markdown
# OECD Chapter VII / IRS SCM Management Fee Pool — CloudScale Holdings Group

- **Period:** `FY 2025` | **Regime:** OECD 5.0% LVAIGS Safe Harbor | **Allocation Key:** `HEADCOUNT`
- **HQ Cost Pool:** Total **$640,000.00** | **0% Shareholder Cost Excluded:** **$90,000.00** | **Direct Pool:** $60,000.00 | **Indirect Pool:** $490,000.00 | **Total Chargeable:** **$550,000.00**
- **Intercompany Billing:** Parent Retained **$220,500.00** | Cross-Charged Base **$329,500.00** | Markup (5.0%) **$16,475.00** | **Total Invoiced to Subs:** **$345,975.00**
- **Integer-Cent Tie-Out Verification:** Pool Allocation Drift **$0.00** (VERIFIED)

| Legal Entity | Country | Role | Share % | Direct Cost | Indirect Alloc | Cost Base | Markup % | Markup ($) | Total IC Invoice | Parent Retained |
| --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CloudScale Holdings Inc | US | PARENT | 45.0% | $0.00 | $220,500.00 | $220,500.00 | 0.0% | $0.00 | **$0.00** | $220,500.00 |
| CloudScale Europe Ltd | IE | SUB | 25.0% | $60,000.00 | $122,500.00 | $182,500.00 | 5.0% | $9,125.00 | **$191,625.00** | $0.00 |
| CloudScale India R&D Pvt Ltd | IN | SUB | 30.0% | $0.00 | $147,000.00 | $147,000.00 | 5.0% | $7,350.00 | **$154,350.00** | $0.00 |
| **TOTAL** | — | — | **100.0%** | **$60,000.00** | **$490,000.00** | **$550,000.00** | — | **$16,475.00** | **$345,975.00** | **$220,500.00** |

### JE #3 — Consolidation Elimination Entry ($0.00 Net Impact)

| Entity | Account | Account Name | Debit | Credit | Memo |
| --- | :---: | --- | ---: | ---: | --- |
| CONSOLIDATION | `4910` | ELIM: Intercompany Service Revenue | $345,975.00 |  | Eliminate intercompany management fee revenue on consolidation |
| CONSOLIDATION | `6910` | ELIM: Intercompany Service Expense |  | $345,975.00 | Eliminate intercompany management fee expense on consolidation |
| CONSOLIDATION | `2350` | ELIM: Intercompany Accounts Payable | $345,975.00 |  | Eliminate intercompany AP against Parent IC AR |
| CONSOLIDATION | `1350` | ELIM: Intercompany Accounts Receivable |  | $345,975.00 | Eliminate intercompany AR against Subsidiary IC AP |
| **TOTAL** | — | **Balanced: YES (Drift $0.00)** | **$691,950.00** | **$691,950.00** | — |
```

### 3. 22-Jurisdiction Documentation Matrix & CbCR FX Secondary-Filing Cliff

```bash
node bin/cli.mjs thresholds --input samples/cbcr-fx-cliff-830m.json
```

```markdown
- **Ultimate Parent:** `US` | **Consolidated Revenue:** **$830,000,000** (€768,518,519 @ `1.08` EUR/USD)
- **CbCR Status:** OECD €750M Trigger **REQUIRED** | IRS Form 8975 ($850M) Trigger **BELOW** | FX Secondary-Filing Cliff: **ALERT — DETECTED**
- **US Statutory Penalty Exposure:** Form 5472 ($25K/form) **$0** | Form 5471 ($10K/form) **$50,000**

> **CbCR FX Cliff Check:** FX SECONDARY-FILING CLIFF: Consolidated revenue ($830.0M) sits below IRS Form 8975's $850M USD floor, yet equals €768.5M (>= €750M OECD CbCR at 1.08 EUR/USD). EU/OECD subsidiaries face local secondary CbCR filing unless the US parent files Form 8975 voluntarily.
```

## Programmatic ESM Library API

```js
import fs from "node:fs";
import {
  calcIrs482Percentile,
  computeTransferPricingStudy,
  normalizeStudyInput,
} from "./src/engine.mjs";

const raw = JSON.parse(
  fs.readFileSync("samples/us-saas-eu-india-28m.json", "utf8")
);
const study = normalizeStudyInput(raw);
const result = computeTransferPricingStudy(study);

console.log({
  q1: result.iqr.q1,                                             // 6.20
  median: result.iqr.median,                                     // 8.50
  q3: result.iqr.q3,                                             // 11.40
  testedPli: result.testedParty.testedPli,                       // 4.50
  verdict: result.testedParty.verdict,                           // "BELOW_Q1"
  medianTrueUpUsd: result.testedParty.medianTrueUpCents / 100,   // 120000
  penaltyTier: result.testedParty.penalty.riskLevel,             // "LOW"
  poolTieOutDriftCents: result.managementFee.poolTieOutVarianceCents, // 0
  elimJeVarianceCents: result.managementFee.journalEntries[2].varianceCents, // 0
  jurisdictionsEvaluated: result.complianceMatrix.rows.length,   // 22
});
```

## Important Non-CPA, Non-Tax, Non-Legal & Not-a-Statutory-Study Disclaimer

`oecd-irc482-transfer-pricing-iqr-cli` is an **offline mathematical calculation and compliance screening utility** — it is **not** a Certified Public Accountant (CPA), international tax advisor, transfer pricing economist, law firm, or statutory contemporaneous transfer pricing study under `IRC §6662(e)(3)(B)`, `Treas. Reg. §1.6662-6(d)`, or `OECD BEPS Action 13`.

- Statutory transfer pricing compliance requires a full **Functional, Asset & Risk (FAR) analysis**, **DEMPE intangible ownership assessment**, commercial comparable screening (e.g., BvD Orbis / S&P Capital IQ / Compustat / Royaltystat), working-capital and accounting-consistency adjustments, intercompany legal agreements, withholding tax and permanent establishment analysis, and verification of local-country LVAIGS / Pillar One Amount B elections.
- Jurisdiction revenue thresholds, exchange rates, filing deadlines, and statutory penalties change frequently across the 22 tracked tax authorities. Always verify current-year statutory requirements with qualified international tax counsel or a licensed transfer pricing specialist before filing returns (`Form 5471`, `Form 5472`, `Form 8975`, `§90 AO`, `Form T106`, `Form 3CEB`, etc.) or booking year-end true-up entries.
- All records in `samples/` and built-in presets are 100% synthetic fictional test data.

## Running Tests

```bash
npm test
# or
node --test
```

## Related Tools

- **[TransferPricingSheet Web Workbench (`https://transferprice.hanzilla.co`)](https://transferprice.hanzilla.co)** — Interactive 100% browser-local IRC §482 & OECD Transfer Pricing IQR, Median True-Up, Chapter VII Management Fee Pool, and 22-Jurisdiction Threshold workbench with `.xlsx` and PDF exports.
- **[Hanzilla Offline Finance & Dev Tools (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)** — Full directory of zero-upload local financial & engineering utilities.

## License

MIT — see [LICENSE](LICENSE).
