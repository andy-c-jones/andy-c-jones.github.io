// Retail snapshot compiled 22 December 2026 from the linked online shelf prices, excluding loyalty offers.
// Earnings are from ONS ASHE 2026, Eurostat nama_10_fte (Ireland 2025), and BLS CPS Q3 2026.
export const benchmarkDate = "2026-12-22";

type Tea = { name: string; bags: number; pack: number; retailer: string; url: string };
type Market = {
    name: string;
    locale: string;
    currency: string;
    salary: number;
    measure: string;
    release: string;
    source: string;
    url: string;
    teas: Tea[];
};

const tescoBreakfast = "https://www.tesco.com/shop/en-GB/buylists/all-breakfast/breakfast-drinks?count=24&page=2";

export const markets = {
    uk: {
        name: "United Kingdom",
        locale: "en-GB",
        currency: "GBP",
        salary: 40911,
        measure: "Median gross annual earnings for full-time employees in their job for at least a year (April 2026).",
        release: "2026-10-22",
        source: "ONS ASHE",
        url: "https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/bulletins/annualsurveyofhoursandearnings/2026",
        teas: [
            { name: "Yorkshire Tea", bags: 80, pack: 3.90, retailer: "Tesco", url: "https://www.tesco.com/shop/en-GB/products/254888441" },
            { name: "PG Tips Original", bags: 80, pack: 3.00, retailer: "Tesco", url: "https://www.tesco.com/shop/en-GB/products/390093191" },
            { name: "Tetley Original", bags: 80, pack: 3.15, retailer: "Tesco", url: tescoBreakfast },
            { name: "Twinings English Breakfast", bags: 80, pack: 5.00, retailer: "Tesco", url: "https://www.tesco.com/shop/en-GB/products/313609608" },
            { name: "Tesco own-brand", bags: 80, pack: 1.40, retailer: "Tesco", url: tescoBreakfast },
        ],
    },
    ie: {
        name: "Ireland",
        locale: "en-IE",
        currency: "EUR",
        salary: 64387,
        measure: "Average annual salary per employee, with part-time pay expressed as a full-time equivalent (2025).",
        release: "2026-11-06",
        source: "Eurostat",
        url: "https://ec.europa.eu/eurostat/databrowser/view/nama_10_fte/default/table?lang=en",
        teas: [
            { name: "Barry's Gold Blend", bags: 80, pack: 4.09, retailer: "SuperValu", url: "https://shop.supervalu.ie/product/barrys-tea-gold-blend-80-bags-250-g-id-1023887001" },
            { name: "Lyons Original Blend", bags: 80, pack: 4.00, retailer: "SuperValu", url: "https://shop.supervalu.ie/product/lyons-original-blend-tea-80-pack-232-g-id-1013607003" },
        ],
    },
    us: {
        name: "United States",
        locale: "en-US",
        currency: "USD",
        salary: 1232 * 52,
        measure: "Median usual weekly earnings for full-time wage and salary workers (Q3 2026), annualised at 52 weeks.",
        release: "2026-10-21",
        source: "US Bureau of Labor Statistics",
        url: "https://www.bls.gov/news.release/archives/wkyeng_10212026.htm",
        teas: [
            { name: "Lipton Black Tea", bags: 100, pack: 4.97, retailer: "Walmart", url: "https://www.walmart.com/ip/Lipton-Black-Tea-Bag-100ct/15177516255" },
            { name: "Tetley Classic Blend", bags: 100, pack: 3.68, retailer: "Walmart", url: "https://www.walmart.com/ip/Tetley-Classic-Blend-Rich-Black-Tea-100-Count-Tea-Bags/772299676" },
            { name: "Red Rose Original", bags: 100, pack: 4.58, retailer: "Walmart Business", url: "https://business.walmart.com/ip/Red-Rose-Original-Tea-Bags-100-Ct/10304302" },
            { name: "Bigelow English Teatime", bags: 20, pack: 3.79, retailer: "Kroger", url: "https://www.kroger.com/p/bigelow-english-teatime-black-tea-bags/0007231000177" },
        ],
    },
} satisfies Record<string, Market>;

export function averageBagPrice(teas: Tea[]) {
    const minorUnitsPerBag = teas.reduce((sum, tea) => sum + Math.round(tea.pack * 100) / tea.bags, 0) / teas.length;
    return Math.round(minorUnitsPerBag * 100) / 10_000;
}

export function money({ locale, currency }: Pick<Market, "locale" | "currency">, digits = 2) {
    return new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}
