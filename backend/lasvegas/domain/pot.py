from dataclasses import dataclass, field

@dataclass
class Pot:
    amount_cents: int = 0
    contributions: dict[str, int] = field(default_factory=dict)
    def add(self, player_id: str, amount: int) -> None:
        if amount < 0:
            raise ValueError('Contributo negativo non valido.')
        self.amount_cents += amount
        self.contributions[player_id] = self.contributions.get(player_id, 0) + amount
    def award(self, payouts: dict[str, int]) -> None:
        if sum(payouts.values()) != self.amount_cents:
            raise ValueError('La distribuzione deve coincidere con il piatto.')
        self.amount_cents = 0
        self.contributions.clear()
