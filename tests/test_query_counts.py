"""Lists read in a fixed number of queries, however many rows they hold: no query per row."""
from contextlib import contextmanager

from sqlalchemy import event

from app.cache import atp_cache
from app.db import SessionLocal, engine
from app.modules.inventory import service as inventory


@contextmanager
def counted():
    statements = []

    def record(_conn, _cursor, statement, *_rest):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", record)


def test_a_stores_availability_is_read_in_two_queries_not_one_per_item(fresh_data):
    atp_cache.clear()                                   # a cache miss is the case that reads the database
    with SessionLocal() as db, counted() as statements:
        rows = inventory.availability(db, 1)
    assert len(rows) > 5
    assert len(statements) <= 2, statements             # the store, then the levels with their SKUs


def test_near_expiry_is_read_in_two_queries_not_one_per_batch(fresh_data):
    with SessionLocal() as db, counted() as statements:
        batches = inventory.near_expiry(db, 1, days=400)
    assert len(batches) > 5
    assert len(statements) <= 2, statements             # the store, then the batches with their bins and SKUs
