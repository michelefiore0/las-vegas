"""Small JSON forest evaluated without scikit-learn in production."""
import json
from functools import lru_cache
from importlib.resources import files


@lru_cache(maxsize=1)
def _trees():
    return json.loads(files(__package__).joinpath('preflop_forest.json').read_text())


def estimate_share(ranks, players):
    features = (*sorted(ranks), players)
    predictions = []
    for tree in _trees():
        index = 0
        while tree[index][0] >= 0:
            feature, threshold, left, right = tree[index]
            index = left if features[feature] <= threshold else right
        predictions.append(tree[index][1])
    return sum(predictions) / len(predictions)
