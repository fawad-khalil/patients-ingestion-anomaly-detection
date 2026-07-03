# Scale Note — 1 → 10,000 Patients

The current system runs the whole pipeline (ingest → normalize → persist →
snapshot) synchronously, in-process, for one patient. Getting to 10k patients
is a scaling problem, not a redesign — every seam below already exists in the
current code and just needs to move from "one process, one call" to
"many workers, partitioned data."

```
        ┌────────────┐      ┌──────────────────────────┐
 files/ │  Ingestion │──▶───│  Queue (per-source jobs) │
 device │  triggers  │      └──────────────┬───────────┘
  sync  └────────────┘                     │
                                            ▼
                              ┌─────────────────────────┐
                              │  N stateless ingestion   │
                              │  workers (adapter +      │
                              │  normalize, unchanged)   │
                              └────────────┬─────────────┘
                                           │ upsert on dedupeKey
                                           ▼
                    ┌──────────────────────────────────────────┐
                    │ Postgres — Observation/Anomaly partitioned│
                    │ by patientId, then by time                │
                    └───────────┬───────────────────┬──────────┘
                                │ writes            │ reads
                                ▼                   ▼
                        primary (ingest)     read replicas (snapshot API)
                                │
                                ▼
                    materialized snapshot row per patient,
                    updated incrementally on each new observation
```

- **Stateless ingestion workers behind a queue.** The `SourceAdapter` interface
  is already a pure function of its input file/payload — it has no shared
  in-process state. Moving from "call it directly" to "a worker pool pulls
  jobs off a queue" is additive: one job per source file/device-sync event,
  fanned out across as many workers as ingestion volume needs.
- **Patient/time-partitioned timeline.** `Observation` (and `Anomaly`) tables
  partition by `patientId` (hash or range) and secondarily by time. At 10k
  patients with dense wearable data, this keeps per-patient timeline scans and
  snapshot queries bounded instead of scanning one ever-growing table.
- **Read replicas for the snapshot path.** Snapshot reads are frequent and
  read-only; ingestion writes are bursty but comparatively rare per patient.
  Splitting reads onto replicas isolates the snapshot API's latency from
  ingestion load.
- **Materialized, incrementally-updated snapshots.** Recomputing a snapshot
  from the full timeline on every `GET` doesn't scale once each patient has
  years of dense data. Instead, a materialized snapshot row per patient is
  updated incrementally as each new observation lands (only the affected
  sections — latest vitals of that `kind`, adherence window, watch-list —
  are recomputed), and the API serves the precomputed row.
- **Idempotent, at-least-once ingestion is already built in.** The
  `dedupeKey` (kind + effectiveTime + source + device) upsert from commit 03
  is exactly what lets queued workers retry a failed or redelivered job
  without special-casing dedup in the queue layer — a job can be replayed
  safely, at any scale, with no additional logic.
- **Observability and backpressure for device bursts.** Many wearables syncing
  at once (e.g., a fleet re-syncing after an outage) needs queue-depth
  monitoring and backpressure (rate-limit or shed low-priority jobs), not just
  "add more workers" — otherwise a burst degrades snapshot latency for
  unrelated patients sharing the same database.
- **PHI hardening is the real-world layer this note doesn't build.**
  Encryption at rest and in transit, audit logging on every read/write of
  patient data, and per-tenant/per-facility isolation are out of scope for
  this exercise (per the brief) but are not optional at 10k real patients —
  they're the actual production requirement this scale note assumes gets
  built alongside the throughput work above, not after it.
