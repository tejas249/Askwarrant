# Operations Runbook

Database backups run every night as a full backup at 02:00 UTC. The backup archives are copied to a cold storage bucket in eu-central-1 and each archive is retained for 35 days before it is deleted automatically. Restore drills are performed by the platform team twice a year, and every drill is written up in the shared drive.

When the primary database becomes unhealthy, Patroni promotes the replica. The failover to the replica takes about 90 seconds, during which writes are rejected and applications retry with exponential backoff. After a failover the old primary is rebuilt from the new primary instead of being reattached.

TLS certificates are issued by Certbot and renew automatically 30 days before expiry. A wildcard certificate covers every hostname under acme.example. If a renewal fails twice in a row the platform team is paged, because browsers reject expired certificates immediately and customers would see warnings.

Paging goes through PagerDuty. An unacknowledged page is escalated from the primary engineer to the secondary after 10 minutes, and then to the engineering manager once 25 minutes have passed in total. Managers are expected to acknowledge pages from their phones and to start a bridge call if the incident is customer facing.

Application logs are kept hot in Loki for 14 days so they can be searched quickly. After that they are archived to object storage where they remain for 180 days, then they are expired. Audit logs follow a separate and longer retention schedule owned by the security team.

The autoscaling group in us-east-1 may grow to a maximum of 48 nodes. An alert fires when average CPU stays above 80% for 10 minutes, and the alert links to a dashboard showing per-service saturation. Raising the maximum node count requires a ticket and sign-off from the finance partner.

Planned maintenance happens on Tuesdays between 06:00 and 08:00 UTC. Maintenance is announced 72 hours ahead on the public status page, and risky changes are never scheduled outside this window unless an incident commander approves it in writing.

Remote access to internal tools goes through the Tunnelkit VPN. Hardware security keys are mandatory for multi-factor authentication, and keys are issued by IT on request. Each VPN session expires after 12 hours and users must sign in again.

Feature flags older than 60 days must either be removed or justified during the quarterly flag review. Stale flags add branching paths that nobody tests, so the review lists every flag with its owner and last-changed date.

The monthly cloud budget is $210,000. Finance gets an alert when spend crosses 90% of the budget, and teams that are over their allocation have to present a cost reduction plan at the next operations review.

During an incident the status page at status.acme.example is updated every 30 minutes, even when there is nothing new to report. The incident commander owns those updates and may delegate them to a communications lead.

Game days are held on the first Thursday of every quarter on the staging environment. Teams rehearse failure scenarios such as a lost availability zone, and findings are tracked as action items with owners and due dates.

Our shared Redis 7 cluster has 6 shards and uses the allkeys-lru eviction policy. Teams must not store data in Redis that cannot be rebuilt from the primary database, since keys can be evicted at any time under memory pressure.

Customer data for EU tenants must stay in eu-west-1 at all times. Replication of that data to any region outside the EU is prohibited, and exports to other regions need written approval from the data protection officer.
