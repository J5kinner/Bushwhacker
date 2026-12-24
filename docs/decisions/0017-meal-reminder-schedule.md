# 0017. Meal reminder runs on a Vercel Schedule

- **Status:** Proposed
- **Date:** 2026-12-24

## Context

Whoever is cooking needs a push once a day, early enough to start dinner.
[ADR 0009](0009-calendar-reminders-web-push.md) used an external pinger because calendar reminders needed five-minute ticks, which Vercel Hobby cannot run.
That sender was removed with the calendar, and a daily reminder does not need it.
Vercel Cron Jobs only accept UTC and run at any time within the hour on Hobby, so 4pm would drift with daylight saving.
Vercel now calls them legacy, in favour of [Schedules](https://vercel.com/docs/schedules), which take a timezone and run within 15 minutes on Hobby.

## Decision

A static schedule in `vercel.json` calls `/api/reminders/meals` at 16:00 `Australia/Sydney`, authenticated with `CRON_SECRET`.
Each person is told about tonight's dinner and tomorrow's breakfast and lunch, but only the meals they are cooking.
Sent reminders are not recorded, so a rare duplicate delivery repeats a notification.

## Consequences

There is no outside service to keep running, and the reminder stays at 4pm all year.
Schedules are in beta; the route is a plain authenticated `GET`, so a cron job or pinger could call it instead.
The timezone is written in `vercel.json` as well as `households.timezone`, so moving house means changing both.
A failed run is not retried, so that day's reminder is missed.
Preview deployments do not run the schedule on their own.
