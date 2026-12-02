The new live attendance functionalities are approved in principle.

Please verify their behavior against the V2 Fair Rotation specification, particularly:

1. Late arrivals accumulate entitlement only from their actual arrival time.
2. Voluntary rest freezes existing fairness debt without accumulating additional entitlement, waiting priority or bypass counts.
3. Returning from rest preserves previous match history and accumulated entitlement.
4. Early departures stop entitlement accumulation.
5. Players leaving and returning during the same session retain their identity and statistics.
6. Retroactive attendance corrections recalculate the relevant fairness ledger without rewriting assignments that actually occurred.
7. Interrupted matches preserve actual court time without awarding competition points or rating evidence.
8. Duplicate names trigger a warning but do not prevent two genuinely different people from having separate player identities.
9. New players begin at ACR 1.00 when the official rating engine is enabled.
10. Existing players retain their historical ratings when returning after an absence.
11. All attendance changes immediately invalidate stale match recommendations.
12. Session state and attendance history survive application restarts and temporary connectivity loss.

Distinguish functionality already implemented in the live legacy engine from functionality that requires the V2 Fair Rotation Engine.

Add automated lifecycle and regression tests for these scenarios. Preserve the current application's operational stability during the pilot.
