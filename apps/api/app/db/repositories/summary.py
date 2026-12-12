"""Summary database repository."""

from __future__ import annotations

from datetime import date, timedelta
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import and_, delete, func, or_, select

from app.db.enums import SummaryKind, SummaryScope
from app.db.models.ai import Summary
from app.db.repositories.base import BaseRepository

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class SummaryRepository(BaseRepository[Summary]):
    """Repository handling database operations for Summary model."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, Summary)

    async def lock_journal_inputs(self, user_id: UUID) -> None:
        """Serialize summary generation with the journal invalidation trigger."""
        await self._session.execute(
            select(
                func.pg_advisory_xact_lock(
                    func.hashtextextended(f"daycache:summaries:{user_id}", 0)
                )
            )
        )

    async def delete_stale_for_day(
        self, user_id: UUID, day_id: UUID, day: date
    ) -> None:
        """Remove stale versions that may still contain the purged entry."""
        week_start = day - timedelta(days=day.weekday())
        week_end = week_start + timedelta(days=6)
        await self._session.execute(
            delete(Summary).where(
                Summary.user_id == user_id,
                Summary.is_stale,
                or_(
                    Summary.day_id == day_id,
                    and_(
                        Summary.scope.in_(
                            (SummaryScope.WEEK, SummaryScope.MONTH, SummaryScope.YEAR)
                        ),
                        Summary.period_start <= week_end,
                        Summary.period_end >= week_start,
                    ),
                ),
            )
        )

    async def get_latest(
        self,
        user_id: UUID,
        scope: SummaryScope,
        kind: SummaryKind,
        *,
        journal_entry_id: UUID | None = None,
        day_id: UUID | None = None,
        period_start: date | None = None,
        content_hash: str | None = None,
    ) -> Summary | None:
        """Returns the most recently created summary matching the criteria.

        Without a hash, return only a current summary. With a verified input
        hash, a matching historical summary can become current again.
        """
        stmt = select(Summary).where(
            Summary.user_id == str(user_id),
            Summary.scope == scope,
            Summary.kind == kind,
        )

        if scope == SummaryScope.ENTRY:
            if not journal_entry_id:
                return None
            stmt = stmt.where(Summary.journal_entry_id == str(journal_entry_id))
        elif scope == SummaryScope.DAY:
            if not day_id:
                return None
            stmt = stmt.where(Summary.day_id == str(day_id))
        elif scope in (SummaryScope.WEEK, SummaryScope.MONTH, SummaryScope.YEAR):
            if not period_start:
                return None
            stmt = stmt.where(Summary.period_start == period_start)

        if content_hash is None:
            stmt = stmt.where(Summary.is_stale.is_(False))
        else:
            stmt = stmt.where(Summary.content_hash == content_hash)

        stmt = (
            stmt.order_by(Summary.created_at.desc(), Summary.id.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
        res = await self._session.execute(stmt)
        summary = res.scalar_one_or_none()
        if summary is not None and summary.is_stale and content_hash is not None:
            summary.is_stale = False
            await self._session.flush()
        return summary

    async def save(
        self,
        user_id: UUID,
        scope: SummaryScope,
        kind: SummaryKind,
        content: str,
        highlights: list[str] | None,
        challenges: list[str] | None,
        themes: list[str] | None,
        mood_analysis: dict[str, Any] | None,
        provider: str,
        model: str,
        prompt_version: str,
        *,
        content_hash: str | None = None,
        journal_entry_id: UUID | None = None,
        day_id: UUID | None = None,
        period_start: date | None = None,
        period_end: date | None = None,
    ) -> Summary:
        """Inserts a new summary row. Never updates existing rows."""
        summary = Summary(
            user_id=str(user_id),
            scope=scope,
            kind=kind,
            content=content,
            highlights=highlights,
            challenges=challenges,
            themes=themes,
            mood_analysis=mood_analysis,
            provider=provider,
            model=model,
            prompt_version=prompt_version,
            content_hash=content_hash,
            journal_entry_id=str(journal_entry_id) if journal_entry_id else None,
            day_id=str(day_id) if day_id else None,
            period_start=period_start,
            period_end=period_end,
        )
        return await self.create(summary)
