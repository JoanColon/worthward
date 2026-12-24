/** Portable educational projection helpers used by Worthward Learn. */
export function compoundInterestProjection({ initial, monthlyContribution, annualReturn, years }) {
  const monthlyRate = (1 + annualReturn / 100) ** (1 / 12) - 1
  let balance = initial
  const balances = [balance]
  const contributions = [initial]
  for (let month = 1; month <= years * 12; month += 1) {
    balance = balance * (1 + monthlyRate) + monthlyContribution
    if (month % 12 === 0) {
      balances.push(balance)
      contributions.push(initial + monthlyContribution * month)
    }
  }
  const totalContributions = initial + monthlyContribution * years * 12
  return { balance, totalContributions, growth: balance - totalContributions, balances, contributions }
}

export function savingsTargetProjection({ income, targetRate, years }) {
  const monthlySavings = (income * targetRate) / 100
  const annualSavings = monthlySavings * 12
  return {
    monthlySavings,
    annualSavings,
    accumulated: annualSavings * years,
    series: Array.from({ length: years + 1 }, (_, year) => annualSavings * year),
  }
}

/** Fixed real-spending withdrawal paths; this is not Worthward's Monte Carlo model. */
export function withdrawalSequenceProjection({ portfolio, annualNeed, annualReturn, inflation, years }) {
  function run(downturn) {
    let value = portfolio
    let depletedYear = null
    const nominal = [value]
    for (let year = 1; year <= years; year += 1) {
      const withdrawal = annualNeed * (1 + inflation / 100) ** (year - 1)
      if (value < withdrawal && depletedYear === null) depletedYear = year
      value = Math.max(0, value - withdrawal)
      const shock = downturn === 'early' ?
        year === 1 ? -20 : year === 2 ? 20 : 0 :
        downturn === 'late' ?
          year === years - 1 ? -20 : year === years ? 20 : 0 :
          0
      value *= 1 + (annualReturn + shock) / 100
      nominal.push(value)
    }
    return { depletedYear, real: nominal.map((value, year) => value / (1 + inflation / 100) ** year) }
  }
  return { baseline: run('none'), early: run('early'), late: run('late') }
}
