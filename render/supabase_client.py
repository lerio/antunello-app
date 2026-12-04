from typing import Any

import requests

from logging_config import setup_logging

logger = setup_logging()

# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


class SupabaseClient:
    """Minimal Supabase REST client for the TR sync flow."""

    def __init__(self, url: str, key: str) -> None:
        if not url or not key:
            raise ValueError("supabase_url and supabase_key are required")
        self._url = url.rstrip("/")
        self._headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    # ------------------------------------------------------------------
    # Dedup helpers
    # ------------------------------------------------------------------

    def _get(self, path: str, what: str) -> list[dict[str, Any]] | None:
        """GET *path* from the REST API; None on any network or HTTP error.

        *what* names the data in log messages.
        """
        try:
            r = requests.get(
                f"{self._url}/rest/v1/{path}",
                headers=self._headers,
                timeout=10,
            )
            if r.ok:
                return r.json()

            logger.warning(
                "Failed to fetch %s: HTTP %d — %s",
                what,
                r.status_code,
                r.text[:300],
            )
        except requests.RequestException as exc:
            logger.error("Network error fetching %s: %s", what, exc)

        return None

    def fetch_external_ids(self, user_id: str) -> set[str]:
        """Return all *external_id* values from pending_transactions.

        Used to skip transactions that were already imported.
        Network / server errors are logged and an empty set is returned
        (conservative — the caller may create duplicates rather than lose
        data).
        """
        rows = self._get(
            f"pending_transactions?select=external_id&user_id=eq.{user_id}",
            "external_ids",
        )
        if rows is None:
            return set()

        ids = {e["external_id"] for e in rows}
        logger.debug("Fetched %d existing external_ids for dedup", len(ids))
        return ids

    def fetch_existing_signatures(
        self, user_id: str, last_sync_at: str | None
    ) -> set[str]:
        """Return signatures of confirmed transactions for dedup.

        Signature format: ``"{amount:.2f}_{date[:10]}_{currency}"``

        Only transactions on or after *last_sync_at* are considered;
        if *last_sync_at* is falsy an empty set is returned.
        """
        if not last_sync_at:
            return set()

        rows = self._get(
            f"transactions?select=amount,date,currency"
            f"&user_id=eq.{user_id}"
            f"&date=gte.{last_sync_at[:10]}",
            "transaction signatures",
        )
        if rows is None:
            return set()

        sigs = {
            f"{float(t['amount']):.2f}_{(t.get('date') or '')[:10]}_{t.get('currency', 'EUR')}"
            for t in rows
        }
        logger.debug(
            "Fetched %d existing transaction signatures for dedup", len(sigs)
        )
        return sigs

    # ------------------------------------------------------------------
    # Writer
    # ------------------------------------------------------------------

    def insert_pending_transactions(self, rows: list[dict[str, Any]]) -> int:
        """Insert rows into *pending_transactions*.

        Returns the number of rows successfully inserted (0 on any error).
        """
        if not rows:
            return 0

        try:
            # ON CONFLICT DO NOTHING: fetch_external_ids is capped at the
            # PostgREST row limit (1000), so it can miss existing rows. Without
            # this, one such row fails the whole batch.
            r = requests.post(
                f"{self._url}/rest/v1/pending_transactions"
                f"?on_conflict=user_id,external_id&select=id",
                headers={
                    **self._headers,
                    "Prefer": "resolution=ignore-duplicates,return=representation",
                },
                json=rows,
                timeout=30,
            )
            if r.ok:
                inserted = len(r.json())
                logger.info(
                    "Inserted %d of %d row(s) into pending_transactions",
                    inserted,
                    len(rows),
                )
                return inserted

            logger.error(
                "Failed to insert pending_transactions: HTTP %d — %s",
                r.status_code,
                r.text[:500],
            )
        except requests.RequestException as exc:
            logger.error(
                "Network error inserting pending_transactions: %s", exc
            )

        return 0
