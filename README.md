# PAM-1 Bandit

<img src="docs/near-miss.jpg" width="440" alt="A slot machine with two cherries on the line and a third stopped just below it. A fruit fly sits on the glass looking at it. The readout says WINNER PAID 0.">

<sub>An illustration. The game itself is further down.</sub>

The habit that's hardest to drop can come from the reward you could count on least.

Here a simulated fruit fly plays a slot machine until the machine stops paying. Some flies had learned on a small win every time. Others had learned on a win four times bigger that came once in four pulls. Both paid the same on average. Afterwards the first group kept pulling 23% of the time and the second 84%.

In the model, dopamine fires on surprise. A sure thing stops being surprising within a few dozen pulls, so very little of it sticks. The long shot never becomes predictable, and the lesson keeps being written.

I set the connections by hand, and none come from a real fly's wiring. So this shows what a learning rule like this can do. It doesn't show what your users, or any fly, will do.

Play it: https://moranetz.github.io/pam1-bandit/

![The page on load: the slot machine, the dopamine trace, the learned value of each lever and the synapse strengths](docs/screenshot.png)

In March 2026 Eon Systems put a model of an adult fruit fly brain inside a simulated body. It runs 138,639 neurons wired from the FlyWire connectome. The synapses in that model are frozen. Pay it every time it pulls a lever and it pulls exactly as often on the thousandth pull as on the first.

This repo is the part that would have to be added. It models the mushroom body, where a fly learns what pays. 400 Kenyon cells feed an approach pathway and an avoid pathway through synapses that can only weaken. Dopamine arriving while a Kenyon cell is active weakens that cell's synapse. Reward neurons (PAM) act on the avoid synapses and omission neurons (PPL1) act on the approach synapses. The output neurons feed back onto the dopamine neurons, so dopamine fires on surprise.

The three levers:

- **Sucrose** pays sugar on a win.
- **Opto-PAM** fires the reward dopamine neurons directly with a red-light pulse. That dopamine arrives whether or not the fly expected it, which is Redish's 2004 addiction model moved into fly circuitry.
- **Food cup** pays a small amount on every pull.

## What the sweep found

Each schedule trains 32 fresh flies for 300 pulls. The fly then chooses between the gamble and the food cup for 120 trials. A shock of 0.4 is added to every gamble pull for 120 more. After 60 more paid pulls without shock, the machine stops paying for 300 trials, and the score is how often the fly still pulls in the final 200.

| Schedule | Picks it over food | With shock 0.4 | Plays a dead machine | Consolidated memory |
|---|---|---|---|---|
| Sugar, win 100%, pays 0.5 | 63% | 36% | 23% | 0.01 |
| Sugar, win 50%, pays 1.0 | 53% | 45% | 69% | 0.76 |
| Sugar, win 25%, pays 2.0 | 60% | 53% | 84% | 0.94 |
| Sugar, win 50%, pays 1.0, 40% of losses are near-misses | 56% | 47% | 73% | 0.70 |
| Sugar, win 50%, pays 1.0, 3 s late | 34% | 22% | 23% | 0.00 |
| Opto, fires 100%, strength 0.5 | 47% | 37% | 69% | 0.76 |
| Opto, fires 50%, strength 1.0 | 56% | 51% | 84% | 0.94 |
| Opto, fires 25%, strength 2.0 | 58% | 53% | 87% | 0.96 |
| Opto, fires 100%, strength 1.0 | 62% | 54% | 89% | 0.98 |

Every sugar row pays 0.5 per pull on average, so those rows differ only in risk.

The sure thing stops surprising the fly within a few dozen pulls. Almost nothing consolidates, and under shock the fly picks it on 36% of pulls. The long shot pays the same on average and holds 53% under shock, with 84% play on a dead machine.

Each opto row gets more pulls on a dead machine than the sugar row with the same odds and size, and more of it consolidates. Under shock it isn't that clean. Repeated with 480 flies per row, opto beat sugar at the coin-flip odds (49% against 45%), tied when every pull paid (both 35%), and lost at the long odds (52% against 54%). An earlier version said opto won all three. That came from using only 8 flies. Opto at strength 1.0 on every pull still gets pulled on 89% of unpaid trials.

The page runs this sweep on load, and every slider feeds the live fly.

## Run it

Two files and no build step. Open `index.html` in a browser with `model.js` beside it.

- `model.js` is the circuit, the learning rule, the choice rule and the sweep. It has no DOM in it and loads in a browser or in Node.
- `index.html` is the machine, the charts and the controls.

## How it is checked

```bash
node --test
```

This needs Node 20 or later and installs nothing. The tests run `model.js` directly. They cover the learning rule (which synapses each dopamine signal weakens, the consolidation threshold, recovery rates), the prediction error on every pull, the opto pulse that no prediction cancels, the choice rule, and the orderings the sweep reports. One test recomputes the sweep and compares it to the table above, so a changed constant fails the build until the table is updated.

```bash
npm ci
npx playwright install chromium
npm run test:page
```

This loads the page in headless Chromium and fails on any console error, uncaught exception or failed request. It then pulls each lever, moves sliders, stops payouts, lets the fly play, re-runs the sweep, and compares the table on the page with the sweep Node computes.

GitHub Actions runs both on every push.

## Limits

- Weights are hand-set. None come from the FlyWire connectome, and the parameters are plausible without being fitted to data. That includes the 2 s time constant behind the payout-delay row.
- FlyWire counts 2,597 Kenyon cells in the right hemisphere and 2,580 in the left. This model has 400.
- Synapses here only weaken, then drift back. Real Kenyon cell output synapses also strengthen when dopamine arrives before the odor (Handler et al. 2019), and Bennett et al. show that a depression-only rule runs out of room once a synapse reaches zero.
- The opto lever only teaches. In Lozada-Perdomo et al. 2025, flies with the whole PAM cluster switched on left the light and fed less, and still learned to seek the paired odor. This model has the learning and none of the aversion.
- Jovanoski et al. 2023 found that flies trained with sugar did not seek through shock the way flies trained by activating a subset of the reward dopamine neurons did. Here the sugar long shot holds 53% under shock, which that experiment does not support.
- Nobody has shown a near-miss effect in flies. Here a near-miss is a cue that shares 60% of its Kenyon cells with the win cue.
- Consolidated memories never fully extinguish in this model. The size of the leftover pull cycle on an unpaid machine depends on a recovery rate I picked.

## Next: the full brain

[FULL-BRAIN.md](FULL-BRAIN.md) is the plan for running this game on the 138,639-neuron FlyWire brain model with learning added. It has the setup commands, the cell selectors, a plasticity sketch, the traps and the compute budget.

## Sources

- Bennett, Philippides & Nowotny 2021, [Learning with reinforcement prediction errors in a model of the Drosophila mushroom body](https://www.nature.com/articles/s41467-021-22592-4). The prediction-error feedback.
- Springer & Nawrot 2021, [A mechanistic model for reward prediction and extinction learning in the fruit fly](https://www.eneuro.org/content/8/3/ENEURO.0549-20.2021). The depression-only rule, with PAM on the avoid pathway and PPL1 on the approach pathway.
- Redish 2004, [Addiction as a computational process gone awry](https://www.science.org/doi/10.1126/science.1102384). The dopamine term no prediction cancels.
- Handler et al. 2019, [Distinct dopamine receptor pathways underlie the temporal sensitivity of associative learning](https://doi.org/10.1016/j.cell.2019.05.040). Depression and potentiation at the same synapses, set by timing.
- Jovanoski et al. 2023, [Dopaminergic systems create reward seeking despite adverse consequences](https://www.nature.com/articles/s41586-023-06671-8)
- Lozada-Perdomo et al. 2025, [Dual roles of Drosophila reward-encoding dopamine neurons in regulating innate and learned behaviors](https://pmc.ncbi.nlm.nih.gov/articles/PMC12661156/)
- Schlegel et al. 2024, [Whole-brain annotation and multi-connectome cell typing of Drosophila](https://www.nature.com/articles/s41586-024-07686-5). The Kenyon cell counts, from the [annotation table](https://github.com/flyconnectome/flywire_annotations).
- [Eon Systems fly-brain](https://github.com/eonsystemspbc/fly-brain). The neuron count is the row count of `data/2025_Completeness_783.csv`.
