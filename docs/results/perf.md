| Cache result | Samples | Median ms | Mean ms |
|---|---|---|---|
| miss | 20 | 12.58 | 14.05 |
| hit | 20 | 1.75 | 1.79 |

| Endpoint | Req/s (avg) | p50 ms | p97.5 ms | p99 ms | Errors | Non-2xx |
|---|---|---|---|---|---|---|
| GET /api/summary | 1678.2 | 11 | 25 | 30 | 0 | 0 |
| GET /api/dashboard | 126.7 | 145 | 308 | 440 | 0 | 0 |
| GET /api/invoices | 130 | 141 | 228 | 528 | 0 | 0 |
| GET /api/customers | 47.8 | 394 | 776 | 779 | 0 | 0 |
| GET /api/commands | 1029.7 | 17 | 30 | 43 | 0 | 0 |
