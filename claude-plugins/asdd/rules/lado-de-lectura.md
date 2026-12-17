---
inclusion: always
---

# Read Side with Published Views per Module (lado de lectura)

Design guideline for modular systems (a modular monolith or a few services over one relational database) whose modules only know each other through contracts. Use it as the basis of an ADR when a project adopts it; Design cites it, Task Planning and Implementation follow it, QA and Refactor check it (`refactorizar-antes-de-ampliar.md`, RA-01 to RA-04).

## Problem

With "modules only talk through contracts", a use case that renders a list with data from other modules asks for it through contracts that are almost always **per entity**: `customers.currentPayer(customerId)`, `invoices.invoiceOf(orderId)`, `payments.balanceOf(customerId)`. Called row by row, every list becomes an N+1 across modules: a list of orders can cost thousands of queries, a detail screen polled every few seconds multiplies it, and every new screen brings the N+1 back because the default rule is the per-entity contract. Adding one bulk operation per screen combination makes contracts grow until they expose the module internals, which is what the contract rule was meant to prevent.

## Four ways to compose a read, and when to use each

| Pattern | What it is | Use it when |
|---|---|---|
| **A, contract per entity** | The owner module's use case or query contract, one entity at a time | Writes, and reads of a single entity (one invoice, the balance of one customer) |
| **A in bulk** | One contract call per **page**, with the ids of a bounded page (≤ 100 rows) | The screen already has the page ids and the owner already offers the bulk operation |
| **B, published views** | The owner module publishes read-only SQL views in its own schema `<module>_api`; the consumer's read adapter joins its own tables with those views in **one statement** | Any read route (list, detail, poll, export) whose rows need data from another module when the number of rows grows with the data, or when filtering, searching, sorting or paging depends on that data |
| **C, materialized read models** | Projection tables fed by events, or materialized views, with their refresh | Only when B is measured to be too slow for the volume, or the computation is expensive and a known staleness is acceptable. Adds moving parts (refresh, lag, rebuild) |
| **D, reports module** | A read-only `reports` module that reads the same `*_api` views | Reports for third parties that cross many modules and belong to no single one |

**Never:** a contract call per row of a list, a query per row, or a read adapter reading another module's tables outside its `<module>_api` schema.

## Rules of pattern B

1. **The read contract of a module is its `<module>_api` schema**, with read-only views. The owner module creates and maintains them (its migrations, its tests) with the same formula as its domain. A view of `<module>_api` reads only tables and views of `<module>` and views of other `*_api` schemas, never another module's tables.
2. **Least data:** each view exposes only the columns its consumers need. Sensitive personal or financial data (bank accounts, emails, phone numbers) does not go into views unless a consumer needs it, and then with per-column `SELECT` grants only for the modules that show it. Views read with the owner's privileges (not `security_invoker`), so readers need no grant on the underlying tables. Each view carries a `COMMENT ON VIEW` with its owner, the design version and its consumers.
3. **Versioned like an API** (expand without breaking): new columns go **at the end**, with `CREATE OR REPLACE VIEW` (which keeps grants); a column is never renamed, removed, or changed in type or meaning. A breaking change is a new view (`v_<name>_2`); the old one is dropped by a later contraction migration when no deployed version reads it.
4. **The reader is a read adapter of the consuming module.** The query use case declares a `Reader…` port; the persistence adapter implements it with **one SQL statement** (at most three) that joins the module's own tables with the `*_api` views it needs, and filters, searches, sorts and pages in SQL when the criterion is in columns. It returns facts (rows with kernel types), not entities. It does not call contracts, apply domain rules or import another module's domain, application or repositories.
5. **Domain logic that cannot be a view** is applied in code over the bulk result, in the query use case of the module that owns the logic (as a pure function over facts). If a filter, sort or count depends on it, do it in memory over the bounded bulk result, and page there too.
6. **Writes stay in A** (contracts and domain in the same transaction) but **read in bulk**: no command or event handler calls a contract per row. Views never decide a write: a rule that decides a write is checked through the owner's contract, inside the transaction, with its locks.

## Enforcement in four places

| Where | How |
|---|---|
| **(a) Database grants** | One read role per module (`<app>_reads_<module>`, `NOLOGIN`) with `SELECT` on its own tables and views, on the shared platform tables it reads, and on the `*_api` views it consumes; **no grant on another module's schema**. The application role is a member of every read role without inheriting their privileges (`INHERIT FALSE`, `SET TRUE` on PostgreSQL 16+). Each reader runs its statement under `SET LOCAL ROLE <app>_reads_<module>` inside the operation's transaction, then `RESET ROLE`. A reader that names another module's private table fails in its integration test and in production (permission error → 500), never silently |
| **(b) Module boundaries (lint)** | Files of the read adapters cannot import another module's domain, application or repositories (`no-restricted-imports` generated per module, or the boundary rules of the monorepo tool), with test cases for the rule itself |
| **(c) A lint rule for SQL across modules** | In the persistence adapter of module `<m>`, a SQL text or a query-builder table name that names `<other>.<table>` outside `<other>_api` is an error; explicit, commented exceptions only on the write side |
| **(d) Contract tests of the views** | With all migrations applied: columns, their order and types; that no view of `<m>_api` depends (following `pg_depend` through the module's views) on another module's tables; that none is `security_invoker`; and the grants of each read role (`has_schema_privilege`, `has_table_privilege`, `has_column_privilege`). The owner also compares each view's values with its domain rule on the same test data |

Plus a **performance budget** per read route (`refactorizar-antes-de-ampliar.md`): at most three SQL statements in the reader; the whole request issues the same number of statements with 1 and with 30 rows; a p95 target with the full data volume, measured by a request-duration metric that also records the query count, and by one budget test per route. Check with `EXPLAIN` that the statement uses indexes on realistic data.

## Migrations and roles

Database roles belong to the server, and the migration role usually cannot create them: an idempotent, password-less script creates the read roles, run by the superuser when the database is created, **on every deployment before migrating**, and at the start of the integration tests. The first migration that creates the `*_api` schemas starts by checking that the roles exist and stops with a clear reason if they do not. Every migration that creates a table or view of `<m>` also grants `SELECT` to its read role.

## Diagram

```mermaid
flowchart LR
    UI[UI] --> CTRL[Controller with its authorization]
    CTRL --> UC[Query use case of the module]
    UC -->|Reader port| RD[Reader in the persistence adapter]
    UC -->|pure rules over facts| DOM[Module domain and kernel]
    RD -->|SET LOCAL ROLE reads_module| SQL[One SQL statement]
    SQL --> OWN[(Own module tables)]
    SQL --> API[(Views of other module_api schemas)]
    API --> OWNER[(Owner module tables)]
    CMD[Write command] -->|contracts in the same transaction, in bulk| OTHER[Use cases of other modules]
```

## Alternatives usually rejected

- **Keep A and add one bulk operation per screen:** contracts grow until they expose module internals, and the screen still composes in memory with one round trip per module. Kept only for small cases (A in bulk).
- **Read other modules' tables directly, without views:** fastest to write, but ties the consumer to the owner's private schema (an owner migration breaks it without warning) and copies domain formulas outside their module.
- **Full CQRS with another database or a query service:** disproportionate for most systems of this size.
- **Compose in the UI or a BFF layer:** the N+1 is still there, now as HTTP requests.

## Consequences

Each screen costs a fixed number of queries, independent of the rows; the owner stays the only one who knows how to compute its data (the view is its formula); contracts become narrow again. In exchange, the SQL of the views becomes part of the module's public contract (versioning, contract tests, comments), there are new server roles to create on every deployment, every migration that creates a table or view grants its read role, and a slow query no longer hides as a thousand small ones: it shows in the statement plan.
