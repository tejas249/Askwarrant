# Engineering Handbook

## On-call

The on-call rotation lasts one week, with handover on Mondays at 11:00 UTC. Each rotation has a primary and a secondary engineer. On-call engineers receive a stipend of $350 per week.

## Deploys

All deploys go through the Shipyard pipeline. Production deploys are frozen on Fridays after 14:00 UTC. The canary stage runs for 20 minutes at 5% of traffic before full rollout.

## Code review

Every pull request needs 2 approvals. Changes that touch billing also need approval from the payments team. Pull requests larger than 400 lines should be split.

## Incidents

A Sev1 incident is a customer-facing outage and must be acknowledged within 5 minutes. A Sev2 incident is degraded service and must be acknowledged within 30 minutes. A postmortem is due within 5 business days of any Sev1 or Sev2.

## Technology stack

The backend is written in Go and uses PostgreSQL 16. The frontend is TypeScript with React. Infrastructure runs on AWS in eu-west-1 and us-east-1 and is managed with Terraform.

## Branching

We use trunk-based development. Branch names are prefixed with the author's initials. Feature flags are managed with Flagpost.

## Database changes

Migrations must be backward compatible for one release. Never run an ALTER TABLE on a table with more than 50M rows without DBA approval.

## Service level objectives

The API availability target is 99.95% per month. The p95 latency target is under 300 ms.

## Secrets

Secrets are stored in Keyvault and rotated every 90 days.

## Developer laptops

Engineers receive a 16-inch MacBook Pro. Laptops are refreshed every 3 years.
