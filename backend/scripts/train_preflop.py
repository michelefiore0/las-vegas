"""Fit on simulated hands and compare on independent Monte Carlo continuations."""
import json
import random
from itertools import combinations_with_replacement
from pathlib import Path
from statistics import mean
from types import SimpleNamespace

from sklearn.ensemble import RandomForestRegressor

from lasvegas.ai.strategy import GameObservation, MonteCarloEvaluator
from lasvegas.domain.cards import Card, Suit


def observations():
    for ranks in combinations_with_replacement(range(1, 11), 3):
        cards = tuple(Card(suit, rank) for suit, rank in zip(Suit, ranks))
        for count in range(2, 9):
            players = tuple(SimpleNamespace(id=str(i), folded=False, eliminated=False) for i in range(count))
            yield (*ranks, count), GameObservation('0', cards, (), (), players, 100)


def export_tree(tree):
    return [
        [-1, round(float(tree.value[i, 0, 0]), 8)] if feature < 0
        else [int(feature), float(tree.threshold[i]), int(tree.children_left[i]), int(tree.children_right[i])]
        for i, feature in enumerate(tree.feature)
    ]


def main():
    cases = list(observations())
    train = MonteCarloEvaluator(random.Random(2026))
    forest = RandomForestRegressor(n_estimators=48, max_depth=13, min_samples_leaf=1, random_state=2026)
    features = [row for row, _ in cases]
    forest.fit(features, [train.estimate(obs, 384).expected_share for _, obs in cases])

    # The same public states can recur in play. Evaluation uses unseen deals.
    reference = MonteCarloEvaluator(random.Random(2027))
    baseline = MonteCarloEvaluator(random.Random(2028))
    truth = [reference.estimate(obs, 512).expected_share for _, obs in cases]
    old = [baseline.estimate(obs, 80).expected_share for _, obs in cases]
    new = forest.predict(features).tolist()
    for name, estimates in [('Monte Carlo', old), ('Random Forest', new)]:
        print(name, 'MAE', round(mean(abs(a-b) for a,b in zip(estimates,truth)), 4))
        for cost in (20, 50, 170):
            price = cost / (100 + cost)
            calls = [estimate >= price - min(.045, price * .25) for estimate in estimates]
            net = mean((share * (100 + cost) - cost) if call else 0 for share, call in zip(truth, calls))
            print(f'  {cost}c: fold {1-mean(calls):.1%}, net per decision {net:.2f}c')
    output = Path(__file__).resolve().parents[1] / 'lasvegas/ai/preflop_forest.json'
    output.write_text(json.dumps([export_tree(est.tree_) for est in forest.estimators_], separators=(',', ':')))


if __name__ == '__main__':
    main()
