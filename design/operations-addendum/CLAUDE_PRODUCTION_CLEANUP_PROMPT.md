I am preparing to use the application for actual Monday Morning Crew sessions.

I noticed that demo players and sample information are still present. Please perform a comprehensive production data cleanup.

Requirements:

1. Identify all demo, seed, mock, placeholder and synthetic data throughout the application.
2. Remove confirmed demo players, sessions, matches, attendance records, results, rankings and statistics from the live environment.
3. Preserve all genuine player registrations, real match history, operational settings and application functionality. Back up existing data before making any destructive changes. Flag ambiguous records for my confirmation.
4. Inspect both the device's persistent local storage and Supabase backup, where applicable. Removing demo data from the source code alone is insufficient if it already exists on my device.
5. Disable automatic demo data seeding in production, including on fresh installations, application updates and storage recovery.
6. Replace all hardcoded sample statistics with real calculated values or appropriate empty states.
7. Retain development fixtures and mathematical simulation data in an isolated testing environment. They must never influence live matchmaking, fairness, rankings or competitive ratings.
8. Ensure restoring a backup cannot unintentionally reintroduce removed demo data.
9. Preserve the separation between pilot sessions and future official competition history.
10. Run the complete regression suite and verify the deployed application.

Please execute this cleanup, deploy the corrected version, and report exactly what was removed, what was preserved and whether any action is required on my phone.

Do not reset the entire database or local storage indiscriminately.

The objective is a clean, reliable production application ready for real-world use.
