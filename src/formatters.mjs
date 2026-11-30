import {
  formatCompactCurrency,
  formatCurrency,
  formatCurrencyWhole,
  formatPliValue,
  fromCents,
  getPliFormula,
  getPliLabel,
} from "./engine.mjs";

function csvEscape(val) {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(","));
  }
  return lines.join("\n");
}

function formatEurWhole(cents) {
  const abs = Math.round(Math.abs(cents) / 100);
  const sign = cents < 0 ? "-" : "";
  return `${sign}€${abs.toLocaleString("en-US")}`;
}

function formatEurCompact(cents) {
  const abs = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}€${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}€${(abs / 1_000).toFixed(0)}K`;
  return `${sign}€${abs.toFixed(0)}`;
}

// ============================================================================
// MARKDOWN FORMATTERS
// ============================================================================

export function formatIqrMarkdown(study, result) {
  const { iqr, testedParty: tp, comparables } = result;
  const pli = iqr.pliType;
  const lines = [];

  lines.push(`# IRC §482 / OECD Interquartile Range (IQR) Benchmark — ${tp.entityName}`);
  lines.push("");
  lines.push(
    `- **Group:** ${study.compliance.groupName} | **Fiscal Year:** FY ${tp.fiscalYear} | **PLI:** ${getPliLabel(pli)} (\`${getPliFormula(pli)}\`)`
  );
  lines.push(
    `- **Controlled Transaction:** ${tp.transactionType} (${tp.country} ↔ ${tp.counterpartyName}, ${tp.counterpartyCountry})`
  );
  lines.push(
    `- **Treas. Reg. §1.482-1(e)(2)(iii)(C) IQR (${iqr.includedCount} Included Comparables):** Min **${formatPliValue(iqr.min, pli)}** | **Q1 (25th): ${formatPliValue(iqr.q1, pli)}** | **Median (50th): ${formatPliValue(iqr.median, pli)}** | **Q3 (75th): ${formatPliValue(iqr.q3, pli)}** | Max **${formatPliValue(iqr.max, pli)}** | Mean **${formatPliValue(iqr.arithmeticMean, pli)}** | IQR Spread **${formatPliValue(iqr.iqrSpread, pli)}**`
  );
  lines.push(
    `- **Audit Note (Excel \`PERCENTILE.INC\` Drift):** Excel linear interpolation would produce Q1 ${formatPliValue(iqr.excelDiagnostic.q1, pli)} / Median ${formatPliValue(iqr.excelDiagnostic.median, pli)} / Q3 ${formatPliValue(iqr.excelDiagnostic.q3, pli)} (not IRS §1.482 compliant).`
  );
  lines.push("");
  lines.push("## Tested Party Arm's-Length Verdict, Median True-Up & IRC §6662 Penalty Risk");
  lines.push("");
  lines.push(`| Metric | Value | Notes |`);
  lines.push(`| --- | ---: | --- |`);
  lines.push(
    `| Tested Party Actual PLI | **${formatPliValue(tp.testedPli, pli)}** | Rev ${formatCurrencyWhole(tp.revenueCents)} · COGS ${formatCurrencyWhole(tp.cogsCents)} · OpEx ${formatCurrencyWhole(tp.opexCents)} · OP ${formatCurrencyWhole(tp.operatingProfitCents)} |`
  );
  lines.push(
    `| Arm's-Length Verdict | **${tp.verdict}** | Statutory IQR band: [${formatPliValue(iqr.q1, pli)}, ${formatPliValue(iqr.q3, pli)}] |`
  );
  lines.push(
    `| IRC §482 Median True-Up | **${formatCurrency(tp.medianTrueUpCents, true)}** | Treas. Reg. §1.482-1(e)(3) snaps out-of-range results to 50th Median (${formatPliValue(iqr.median, pli)}); extra snap vs. nearest quartile: ${formatCurrency(tp.medianSnapExtraCents)} |`
  );
  lines.push(
    `| IRC §6662 Penalty Tier | **${tp.penalty.riskLevel}** | Net §482 Adj: ${formatCurrency(tp.penalty.netSection482AdjustmentCents)} vs. 20% limit ${formatCurrencyWhole(tp.penalty.threshold20PctCents)} / 40% limit ${formatCurrencyWhole(tp.penalty.threshold40PctCents)} |`
  );
  lines.push(
    `| Est. Tax & Active §6662 Exposure | **${formatCurrency(tp.penalty.estimatedTaxUnderpaymentCents)}** tax · **${formatCurrency(tp.penalty.activePenaltyExposureCents)}** penalty | Contemporaneous §6662(e)(3)(B) Docs: ${tp.penalty.protectedByDocs ? "YES (Mitigated if timely)" : "NO"} |`
  );
  lines.push(
    `| OECD Pillar One Amount B | **${tp.amountB.potentiallyInScope ? "POTENTIALLY IN SCOPE" : "OUT OF SCOPE"}** | OpEx/Sales: ${tp.amountB.opexToSalesPct.toFixed(1)}% (3%–30% band) · ${tp.amountB.potentiallyInScope ? tp.amountB.indicativeRosRange : tp.amountB.excludedReason} |`
  );
  lines.push("");
  lines.push(`> **Assessment:** ${tp.penalty.summaryNote}`);
  lines.push("");
  lines.push("## Comparable Companies (3-Year Weighted Average PLI)");
  lines.push("");
  lines.push(
    `| ID | Comparable Company | Country | SIC | Status | Yr 1 | Yr 2 | Yr 3 | 3-Yr Weighted ${pli} |`
  );
  lines.push(`| --- | --- | :---: | :---: | :---: | ---: | ---: | ---: | ---: |`);
  for (const c of comparables) {
    const y0 = c.yearPlis[0] !== undefined ? formatPliValue(c.yearPlis[0], pli) : "—";
    const y1 = c.yearPlis[1] !== undefined ? formatPliValue(c.yearPlis[1], pli) : "—";
    const y2 = c.yearPlis[2] !== undefined ? formatPliValue(c.yearPlis[2], pli) : "—";
    lines.push(
      `| ${c.id} | ${c.name} | ${c.country} | ${c.sicCode} | ${c.included ? "INCLUDED" : "EXCLUDED"} | ${y0} | ${y1} | ${y2} | **${formatPliValue(c.weightedPli, pli)}** |`
    );
  }

  return lines.join("\n");
}

export function formatMgmtFeeMarkdown(study, result) {
  const mf = result.managementFee;
  const lines = [];
  const regimeLabel =
    mf.markupRegime === "LVAIGS_5"
      ? "OECD 5.0% LVAIGS Safe Harbor"
      : mf.markupRegime === "IRS_SCM_0"
      ? "IRS 0.0% Services Cost Method (SCM)"
      : `Custom Markup (${mf.effectiveMarkupPct.toFixed(1)}%)`;

  lines.push(`# OECD Chapter VII / IRS SCM Management Fee Pool — ${study.compliance.groupName}`);
  lines.push("");
  lines.push(
    `- **Period:** \`${mf.periodLabel}\` | **Regime:** ${regimeLabel} | **Allocation Key:** \`${mf.allocationKey}\``
  );
  lines.push(
    `- **HQ Cost Pool:** Total **${formatCurrency(mf.totalPoolCents)}** | **0% Shareholder Cost Excluded:** **${formatCurrency(mf.shareholderExcludedCents)}** | **Direct Pool:** ${formatCurrency(mf.directPoolCents)} | **Indirect Pool:** ${formatCurrency(mf.indirectPoolCents)} | **Total Chargeable:** **${formatCurrency(mf.totalChargeablePoolCents)}**`
  );
  lines.push(
    `- **Intercompany Billing:** Parent Retained **${formatCurrency(mf.retainedByParentCents)}** | Cross-Charged Base **${formatCurrency(mf.totalCrossChargedBaseCents)}** | Markup (${mf.effectiveMarkupPct.toFixed(1)}%) **${formatCurrency(mf.totalMarkupCents)}** | **Total Invoiced to Subs:** **${formatCurrency(mf.totalInvoicedToSubsCents)}**`
  );
  lines.push(
    `- **Integer-Cent Tie-Out Verification:** Pool Allocation Drift **${formatCurrency(mf.poolTieOutVarianceCents)}** (${mf.poolTieOutVarianceCents === 0 ? "VERIFIED" : "VARIANCE"}) | Non-LVAIGS Warnings: ${mf.lvaigsEligibleWarningCount} | Non-SCM Warnings: ${mf.scmEligibleWarningCount}`
  );
  lines.push("");
  lines.push("## Entity-Level Allocation & Billing Schedule");
  lines.push("");
  lines.push(
    `| Legal Entity | Country | Role | Share % | Direct Cost | Indirect Alloc | Cost Base | Markup % | Markup ($) | Total IC Invoice | Parent Retained |`
  );
  lines.push(
    `| --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`
  );
  for (const a of mf.allocations) {
    lines.push(
      `| ${a.entityName} | ${a.countryCode} | ${a.isParent ? "PARENT" : "SUB"} | ${a.allocationSharePct.toFixed(1)}% | ${formatCurrency(a.directCents)} | ${formatCurrency(a.allocatedIndirectCents)} | ${formatCurrency(a.subtotalBaseCents)} | ${a.markupPct.toFixed(1)}% | ${formatCurrency(a.markupCents)} | **${formatCurrency(a.totalInvoiceCents)}** | ${formatCurrency(a.retainedByParentCents)} |`
    );
  }
  lines.push(
    `| **TOTAL** | — | — | **100.0%** | **${formatCurrency(mf.directPoolCents)}** | **${formatCurrency(mf.indirectPoolCents)}** | **${formatCurrency(mf.totalChargeablePoolCents)}** | — | **${formatCurrency(mf.totalMarkupCents)}** | **${formatCurrency(mf.totalInvoicedToSubsCents)}** | **${formatCurrency(mf.retainedByParentCents)}** |`
  );

  lines.push("");
  lines.push("## Balanced $0.00 Intercompany & Eliminating Journal Entries");
  lines.push("");

  for (const je of mf.journalEntries) {
    lines.push(`### ${je.title}`);
    lines.push("");
    lines.push(`*${je.subtitle}*`);
    lines.push("");
    lines.push(`| Entity | Account | Account Name | Debit | Credit | Memo |`);
    lines.push(`| --- | :---: | --- | ---: | ---: | --- |`);
    for (const l of je.lines) {
      lines.push(
        `| ${l.entity} | \`${l.accountCode}\` | ${l.accountName} | ${l.debitCents > 0 ? formatCurrency(l.debitCents) : ""} | ${l.creditCents > 0 ? formatCurrency(l.creditCents) : ""} | ${l.memo} |`
      );
    }
    lines.push(
      `| **TOTAL** | — | **Balanced: ${je.varianceCents === 0 ? "YES" : "NO"} (Drift ${formatCurrency(je.varianceCents)})** | **${formatCurrency(je.totalDebitsCents)}** | **${formatCurrency(je.totalCreditsCents)}** | — |`
    );
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

export function formatThresholdsMarkdown(study, result) {
  const cm = result.complianceMatrix;
  const lines = [];

  lines.push(`# 22-Jurisdiction Transfer Pricing Documentation & CbCR Matrix — ${cm.groupName}`);
  lines.push("");
  lines.push(
    `- **Ultimate Parent:** \`${cm.ultimateParentCountry}\` | **Consolidated Revenue:** **${formatCurrencyWhole(cm.consolidatedRevenueUsdCents)}** (${formatEurWhole(cm.consolidatedRevenueEurCents)} @ \`${cm.eurUsdFxRate.toFixed(2)}\` EUR/USD)`
  );
  lines.push(
    `- **CbCR Status:** OECD €750M Trigger **${cm.exceedsOecd750mEurCbcr ? "REQUIRED" : "BELOW"}** | IRS Form 8975 ($850M) Trigger **${cm.exceedsIrs850mUsdCbcr ? "REQUIRED" : "BELOW"}** | FX Secondary-Filing Cliff: **${cm.cbcrFxCliffDetected ? "ALERT — DETECTED" : "NONE"}**`
  );
  lines.push(
    `- **US Statutory Penalty Exposure:** Form 5472 ($25K/form) **$${cm.form5472PenaltyExposureUsd.toLocaleString("en-US")}** | Form 5471 ($10K/form) **$${cm.form5471PenaltyExposureUsd.toLocaleString("en-US")}**`
  );
  lines.push(
    `- **Jurisdictions Covered:** ${cm.totalJurisdictionsCount} total (${cm.activeJurisdictionCount} active in group · ${cm.requiredCount} active with mandatory filings)`
  );
  lines.push("");
  lines.push(`> **CbCR FX Cliff Check:** ${cm.cbcrFxCliffNote}`);
  lines.push("");
  lines.push(
    `| Code | Country | Region | Active | CbCR | Master File | Local File | Key Return Form | Penalty Highlight |`
  );
  lines.push(`| :---: | --- | --- | :---: | :---: | :---: | :---: | --- | --- |`);
  for (const r of cm.rows) {
    lines.push(
      `| ${r.code} | ${r.country} | ${r.region} | ${r.activeInGroup ? "**YES**" : "—"} | ${r.cbcrStatus} | ${r.masterFileStatus} | ${r.localFileStatus} | ${r.keyReturnForm} | ${r.penaltyHighlight} |`
    );
  }

  return lines.join("\n");
}

export function formatFullReportMarkdown(study, result) {
  return [
    formatIqrMarkdown(study, result),
    "",
    "---",
    "",
    formatMgmtFeeMarkdown(study, result),
    "",
    "---",
    "",
    formatThresholdsMarkdown(study, result),
    "",
    "---",
    "",
    `*Generated offline by \`oecd-irc482-transfer-pricing-iqr-cli\` · Web workbench: https://transferprice.hanzilla.co · Toolkit: https://tools.hanzilla.co*`,
    `*Not CPA, international tax, legal, or statutory transfer pricing study advice.*`,
  ].join("\n");
}

// ============================================================================
// CSV FORMATTERS
// ============================================================================

export function formatIqrCsv(result) {
  const { iqr, testedParty: tp, comparables } = result;
  const headers = [
    "row_type",
    "id",
    "name",
    "country",
    "sic_code",
    "included",
    "pli_type",
    "year1_pli",
    "year2_pli",
    "year3_pli",
    "weighted_pli",
    "q1",
    "median",
    "q3",
    "verdict",
    "median_true_up_usd",
    "penalty_risk_level",
    "active_penalty_exposure_usd",
    "amount_b_in_scope",
  ];

  const rows = comparables.map((c) => [
    "COMPARABLE",
    c.id,
    c.name,
    c.country,
    c.sicCode,
    c.included,
    iqr.pliType,
    c.yearPlis[0] !== undefined ? c.yearPlis[0].toFixed(4) : "",
    c.yearPlis[1] !== undefined ? c.yearPlis[1].toFixed(4) : "",
    c.yearPlis[2] !== undefined ? c.yearPlis[2].toFixed(4) : "",
    c.weightedPli.toFixed(4),
    iqr.q1.toFixed(4),
    iqr.median.toFixed(4),
    iqr.q3.toFixed(4),
    "",
    "",
    "",
    "",
    "",
  ]);

  rows.push([
    "TESTED_PARTY",
    "TESTED",
    tp.entityName,
    tp.country,
    "",
    true,
    iqr.pliType,
    "",
    "",
    "",
    tp.testedPli.toFixed(4),
    iqr.q1.toFixed(4),
    iqr.median.toFixed(4),
    iqr.q3.toFixed(4),
    tp.verdict,
    fromCents(tp.medianTrueUpCents).toFixed(2),
    tp.penalty.riskLevel,
    fromCents(tp.penalty.activePenaltyExposureCents).toFixed(2),
    tp.amountB.potentiallyInScope,
  ]);

  return toCsv(headers, rows);
}

export function formatMgmtFeeCsv(result) {
  const mf = result.managementFee;
  const headers = [
    "section",
    "entity_or_je",
    "country_or_acct",
    "role_or_acct_name",
    "share_pct",
    "direct_usd",
    "indirect_usd",
    "cost_base_usd",
    "markup_pct",
    "markup_usd",
    "invoice_or_debit_usd",
    "retained_or_credit_usd",
    "memo",
  ];

  const rows = mf.allocations.map((a) => [
    "ALLOCATION",
    a.entityName,
    a.countryCode,
    a.isParent ? "PARENT" : "SUBSIDIARY",
    a.allocationSharePct.toFixed(2),
    fromCents(a.directCents).toFixed(2),
    fromCents(a.allocatedIndirectCents).toFixed(2),
    fromCents(a.subtotalBaseCents).toFixed(2),
    a.markupPct.toFixed(2),
    fromCents(a.markupCents).toFixed(2),
    fromCents(a.totalInvoiceCents).toFixed(2),
    fromCents(a.retainedByParentCents).toFixed(2),
    `Tie-out variance: ${fromCents(mf.poolTieOutVarianceCents).toFixed(2)}`,
  ]);

  for (const je of mf.journalEntries) {
    for (const l of je.lines) {
      rows.push([
        je.id.toUpperCase(),
        l.entity,
        l.accountCode,
        l.accountName,
        "",
        "",
        "",
        "",
        "",
        "",
        fromCents(l.debitCents).toFixed(2),
        fromCents(l.creditCents).toFixed(2),
        l.memo,
      ]);
    }
  }

  return toCsv(headers, rows);
}

export function formatThresholdsCsv(result) {
  const cm = result.complianceMatrix;
  const headers = [
    "code",
    "country",
    "region",
    "active_in_group",
    "cbcr_status",
    "master_file_status",
    "local_file_status",
    "cbcr_rule",
    "master_file_rule",
    "local_file_rule",
    "key_return_form",
    "penalty_highlight",
    "amount_b_support",
  ];

  const rows = cm.rows.map((r) => [
    r.code,
    r.country,
    r.region,
    r.activeInGroup,
    r.cbcrStatus,
    r.masterFileStatus,
    r.localFileStatus,
    r.cbcrRule,
    r.masterFileRule,
    r.localFileRule,
    r.keyReturnForm,
    r.penaltyHighlight,
    r.amountBSupport,
  ]);

  return toCsv(headers, rows);
}

export { formatCompactCurrency, formatEurCompact };
