// benefit-rules.js — the benefit rulebook published by the Benefits Agent site.
//
// Each rule is data: its conditions, the figure it works out, the authority it comes
// from and the official page where a visitor checks it. The engine in benefits.js runs
// these rules; no other file hard-codes a threshold.
//
// Every rule is a simplified version of a scheme that has more conditions in law. The
// site says so in each result: "likely" is not an award. Amounts are planning figures.
// Sources checked 2026-12-12: 국세청 (근로·자녀장려금, 월세 세액공제, 중소기업 취업자 감면),
// 서민금융진흥원 (청년도약계좌). Scheme rules change every year; the version is shown with
// every answer.

export const RULES_VERSION = "2026.1";
export const RULES_AS_OF = "2026-12-12";

export const HOUSEHOLD_TYPES = ["single", "one_earner_couple", "dual_income"];

export const SCHEMES = [
  {
    id: "rent_tax_credit",
    name: "Monthly rent tax credit",
    koreanName: "월세 세액공제",
    pays: "A credit against your income tax, claimed in the year-end settlement",
    conditions: [
      "You are the head of a household that owns no home.",
      "Gross pay is 80,000,000 KRW or less a year.",
      "You pay rent for a home you live in (월세), and you have the lease or the landlord's receipt.",
    ],
    officialPage: "https://www.hometax.go.kr/",
    howMuch: (profile) => {
      const annualRent = Math.min(profile.monthlyRent * 12, 10000000);
      const rate = profile.grossAnnual <= 55000000 ? 0.15 : 0.17;
      return Math.round(annualRent * rate);
    },
    evaluate(profile) {
      if (profile.ownsHome) {
        return not("You own a home, so the rent credit does not apply.");
      }
      if (profile.grossAnnual > 80000000) {
        return not("Gross pay is above 80,000,000 KRW, the ceiling for this credit.");
      }
      if (!profile.monthlyRent) {
        return need("Tell me your monthly rent to work out the credit.");
      }
      const rate = profile.grossAnnual <= 55000000 ? "15%" : "17%";
      return likely(`Head of a household with no home, gross pay ${won(profile.grossAnnual)}, rent ${won(profile.monthlyRent)} a month: the credit is ${rate} of up to 10,000,000 KRW of rent a year.`);
    },
    note: "The 15% rate applies up to 55,000,000 KRW of gross pay and 17% above it. Rent above 10,000,000 KRW a year is not counted.",
  },
  {
    id: "youth_savings",
    name: "Youth savings account",
    koreanName: "청년도약계좌",
    pays: "A government contribution on top of what you save each month",
    conditions: [
      "You are between 19 and 34 years old.",
      "Your own income is 75,000,000 KRW or less a year.",
      "Your household income is at or below 250% of the median, which the bank checks.",
    ],
    officialPage: "https://www.kinfa.or.kr/",
    howMuch(profile) {
      // The scheme pays a share of what the saver puts in, up to a monthly ceiling.
      const monthly = Math.min(700000, Math.max(0, Math.round(profile.grossAnnual / 12 * 0.1)));
      return monthly * 12 * 0.3;
    },
    evaluate(profile) {
      if (profile.age < 19 || profile.age > 34) {
        return not(`The account is for ages 19 to 34; you are ${profile.age}.`);
      }
      if (profile.grossAnnual > 75000000) {
        return not("Your own income is above 75,000,000 KRW, the ceiling for this account.");
      }
      return {
        status: "likely",
        reason: `You are ${profile.age} with income of ${won(profile.grossAnnual)}, inside the age and income limits. The bank also checks household income against 250% of the median, which this site cannot see.`,
        estimateIsPartial: true,
      };
    },
    note: "Household income and the account's own monthly limits decide the final contribution; the estimate here is a planning figure only.",
  },
  {
    id: "earned_income_credit",
    name: "Earned income tax credit",
    koreanName: "근로장려금",
    pays: "A cash payment from the tax office, paid twice a year",
    conditions: [
      "Your household's total income is under the ceiling for your household type.",
      "Household assets are under 240,000,000 KRW.",
      "You are employed or self-employed with income.",
    ],
    officialPage: "https://www.hometax.go.kr/",
    ceilings: { single: 22000000, one_earner_couple: 32000000, dual_income: 44000000 },
    howMuch(profile) {
      const ceiling = this.ceilings[profile.householdType] ?? this.ceilings.single;
      if (profile.grossAnnual >= ceiling) return 0;
      const ratio = 1 - profile.grossAnnual / ceiling;
      const max = profile.householdType === "single" ? 1650000 : 3300000;
      return Math.round(max * Math.min(1, 0.3 + ratio));
    },
    evaluate(profile) {
      const ceiling = this.ceilings[profile.householdType] ?? this.ceilings.single;
      if (profile.grossAnnual >= ceiling) {
        return not(`Household income of ${won(profile.grossAnnual)} is above the ${won(ceiling)} ceiling for a ${householdLabel(profile.householdType)} household.`);
      }
      if (profile.assetsOver240M === true) {
        return not("Household assets above 240,000,000 KRW rule the credit out.");
      }
      if (profile.assetsOver240M === null) {
        return need("Are your household's assets under 240,000,000 KRW? The credit needs that too.");
      }
      return likely(`Household income of ${won(profile.grossAnnual)} is under the ${won(ceiling)} ceiling for a ${householdLabel(profile.householdType)} household, and the asset limit is met.`);
    },
    note: "The payment shrinks as income rises and also depends on the household's assets and on which half of the year the income fell in.",
  },
  {
    id: "child_credit",
    name: "Child tax credit",
    koreanName: "자녀장려금",
    pays: "A cash payment for each child under 18 in a low-income household",
    conditions: [
      "Household income is under 70,000,000 KRW a year.",
      "At least one child under 18 lives with you.",
      "Household assets are under 240,000,000 KRW.",
    ],
    officialPage: "https://www.hometax.go.kr/",
    howMuch: (profile) => Math.round(profile.children * 1000000 * 0.6),
    evaluate(profile) {
      if (!profile.children) {
        return not("No child under 18 is recorded, and the credit is paid per child.");
      }
      if (profile.grossAnnual > 70000000) {
        return not("Household income is above 70,000,000 KRW, the ceiling for this credit.");
      }
      if (profile.assetsOver240M === true) {
        return not("Household assets above 240,000,000 KRW rule the credit out.");
      }
      return likely(`Household income is under the 70,000,000 KRW ceiling and ${profile.children} child(ren) under 18 are recorded.`);
    },
    note: "The amount per child falls as income rises and is paid with the earned income credit.",
  },
  {
    id: "sme_youth_reduction",
    name: "SME youth income tax reduction",
    koreanName: "중소기업 취업자 소득세 감면",
    pays: "Up to 90% of your income tax reduced for five years",
    conditions: [
      "You are between 15 and 34 years old.",
      "Your employer is a small or medium-sized company (중소기업).",
      "You started the job after the scheme's start date and have not claimed it before.",
    ],
    officialPage: "https://www.hometax.go.kr/",
    howMuch: (profile) => Math.round(Math.min(2000000, profile.grossAnnual * 0.02)),
    evaluate(profile) {
      if (profile.age < 15 || profile.age > 34) {
        return not(`The reduction is for ages 15 to 34; you are ${profile.age}.`);
      }
      if (profile.employerSize === "not_sme") {
        return not("The employer is not a small or medium-sized company.");
      }
      if (profile.employerSize === "unknown") {
        return need("Is the employer a small or medium-sized company (중소기업)? The reduction needs that.");
      }
      return likely(`You are ${profile.age} and the employer is a small or medium-sized company: the reduction applies for up to five years, capped at 2,000,000 KRW a year.`);
    },
    note: "The employer confirms its status; the reduction is claimed through the employer's year-end settlement.",
  },
];

export const DISCLAIMER =
  "This is a planning rulebook, not an award decision. Each scheme has more conditions in law, and the tax office or the bank decides. Check every scheme on its official page before relying on it.";

/**
 * A readable name for a household type.
 *
 * :param type: One of HOUSEHOLD_TYPES.
 * :return: The label.
 */
export function householdLabel(type) {
  if (type === "dual_income") return "two-earner";
  if (type === "one_earner_couple") return "one-earner couple";
  return "single";
}

/**
 * The rulebook as plain data, for the read action and the page.
 *
 * :return: A plain object with every scheme and the rules used.
 */
export function rulebook() {
  return {
    rulesVersion: RULES_VERSION,
    asOf: RULES_AS_OF,
    currency: "KRW",
    householdTypes: HOUSEHOLD_TYPES.map((type) => ({ id: type, label: householdLabel(type) })),
    schemes: SCHEMES.map((scheme) => ({
      id: scheme.id,
      name: scheme.name,
      koreanName: scheme.koreanName,
      pays: scheme.pays,
      conditions: scheme.conditions,
      ceiling: scheme.ceilings || null,
      note: scheme.note,
      officialPage: scheme.officialPage,
    })),
    disclaimer: DISCLAIMER,
  };
}

function won(amount) {
  return `${Math.round(amount).toLocaleString("en-US")} KRW`;
}

function not(reason) {
  return { status: "not_eligible", reason };
}

function likely(reason) {
  return { status: "likely", reason };
}

function need(reason) {
  return { status: "need_more_info", reason };
}
