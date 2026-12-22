---
name: refresh-tea-bag-benchmarks
description: Refresh the Tea Bag Savings calculator's UK, Ireland, and US retail tea prices, salary defaults, and source citations.
---

# Refresh Tea Bag Savings benchmarks

Update the static snapshot in `src/data/tea-bag-benchmarks.ts`. Keep the calculator and site free of runtime requests for benchmark data.

## Retail prices

Open each linked retailer listing. If a link is stale or points to a category, search the retailer for the exact blend and check the product page when available.

| Market | Products to re-check |
| --- | --- |
| UK | Tesco: Yorkshire Tea, PG Tips Original, Tetley Original, Twinings English Breakfast, and Tesco own-brand |
| Ireland | SuperValu: Barry's Gold Blend and Lyons Original Blend |
| US | Walmart: Lipton Black Tea and Tetley Classic Blend; Walmart Business: Red Rose Original; Kroger: Bigelow English Teatime |

Use the regular online shelf price in local currency, excluding loyalty offers, coupons, and shipping. Match the price to the actual bag count for one pack, not its weight or a multipack. If a product is discontinued or cannot be verified, prefer the same blend at another local retailer, then a comparable everyday black tea. Update `name`, `bags`, `pack`, `retailer`, and `url` as needed. Omit unverified prices rather than guessing; note dropped or replaced products in the handoff. Keep a verified sample for every market, or report a blocker instead of publishing an incomplete refresh.

## Annual pay

| Market | Measure and how to find the newest release |
| --- | --- |
| UK | Find the latest annual [ONS ASHE bulletin](https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/bulletins/annualsurveyofhoursandearnings/latest). Use median gross **annual** earnings for full-time employees who have been in their job for at least a year. Link the dated bulletin rather than `/latest`. |
| Ireland | Open [Eurostat `nama_10_fte`](https://ec.europa.eu/eurostat/databrowser/view/nama_10_fte/default/table?lang=en) and select Ireland, euro, and the newest populated year. Use the exact mean annual full-time-adjusted salary per employee from the dataset, not the rounded headline figure. This is a full-time-equivalent mean, unlike the UK and US medians. A [CSO annual earnings median](https://www.cso.ie/en/statistics/earnings/earningsanalysisusingadministrativedatasources/) is a possible alternative, but do not switch measures in a routine refresh: the employee coverage differs. |
| US | Find the latest quarter in the [BLS weekly earnings release archive](https://www.bls.gov/bls/news-release/wkyeng.htm). Use the **not seasonally adjusted** median usual weekly earnings for full-time wage and salary workers, all workers age 16 and over. Multiply by 52 and link the dated release. |

Update `salary`, `measure` (including the reference period), `release` (official publication date), `source`, and `url` for each market. Set `benchmarkDate` to the date the retail snapshot was compiled (`YYYY-MM-DD`), and update the header comment with the new date and earnings release periods.

## Verify

Run `npm run build`, then open `/fun/tea-bag-savings/` in a browser. Switch through all three countries. Check the visible table and source links, currency, and annual salary input. Independently divide each pack price by its bag count and take the unweighted mean of those unit prices; the table default and price input should both match that mean rounded to four decimal places. Edit the inputs and confirm **Reset** restores the selected country's defaults.
