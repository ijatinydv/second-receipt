import json
import re
import secrets
import sys
from decimal import Decimal


def main():
    trace = sys.stdin.read()
    if not re.fullmatch(r"[A-D]{16}", trace):
        raise ValueError("trace must contain exactly 16 A-D characters")

    from django.conf import settings

    settings.configure(
        SECRET_KEY=secrets.token_urlsafe(48),
        PAYMENT_HOST="localhost",
        INSTALLED_APPS=["payments"],
        DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}},
        PAYMENT_VARIANTS={"default": ("payments.dummy.DummyProvider", {})},
        USE_TZ=True,
    )
    import django
    django.setup()

    from django.db import connection
    from payments.models import BasePayment

    class Payment(BasePayment):
        class Meta:
            app_label = "django_control"

    with connection.schema_editor() as editor:
        editor.create_model(Payment)

    payments = {}
    for merchant, order, total in (("A", 1, "50.00"), ("B", 2, "25.00"), ("A", 2, "25.00")):
        payments[merchant, order] = Payment.objects.create(
            variant="default", description=f"Merchant {merchant} order {order}",
            total=Decimal(total), currency="USD", captured_amount=Decimal(total),
            status="confirmed", transaction_id=f"campaign-{merchant}-{order}",
        )

    seen = set()
    remaining = {key: payment.total for key, payment in payments.items()}
    deliveries = {"A": ("A", 1, "refund-A"), "B": ("A", 1, "refund-B"),
                  "C": ("B", 2, "refund-A"), "D": ("A", 2, "refund-D")}
    for char in trace:
        merchant, order, refund_id = deliveries[char]
        key = (merchant, refund_id)
        if key in seen:
            continue
        seen.add(key)
        payment = payments[merchant, order]
        payment.refund(Decimal("25.00"))
        remaining[merchant, order] -= Decimal("25.00")
        payment.refresh_from_db()
        if payment.captured_amount != remaining[merchant, order]:
            raise RuntimeError("persisted captured amount does not match expected balance")

    outstanding = sum(payment.captured_amount for payment in payments.values())
    refunded = sum(payment.total for payment in payments.values()) - outstanding
    if len(seen) != 4 or any(p.status != "refunded" for p in payments.values()):
        raise RuntimeError("refund accounting mismatch")
    print(json.dumps({"refunds": len(seen), "skipped": len(trace) - len(seen),
                      "refundedCents": int(refunded * 100), "remainingCents": int(outstanding * 100)}))


if __name__ == "__main__":
    main()
