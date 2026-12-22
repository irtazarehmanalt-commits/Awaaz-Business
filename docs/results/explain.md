| Query | Winning plan | Index | Keys examined | Docs examined | Returned | ms |
|---|---|---|---|---|---|---|
| Invoice list (newest first) | IXSCAN | tenantId_1_date_-1 | 100 | 100 | 100 | 2 |
| Today's sales | IXSCAN | tenantId_1_date_-1 | 72 | 72 | 72 | 1 |
| Open invoices of one customer | IXSCAN | tenantId_1_status_1_customerId_1 | 135 | 133 | 133 | 3 |
| Customer by name | IXSCAN | tenantId_1_nameKey_1 | 0 | 0 | 0 | 0 |
| Command history | IXSCAN | tenantId_1_createdAt_-1 | 0 | 0 | 0 | 0 |
| Chat thread with one contact | IXSCAN | tenantId_1_customerId_1_createdAt_-1 | 0 | 0 | 0 | 0 |
| Stock item by Urdu name or alias | IXSCAN | tenantId_1_nameKey_1 | 0 | 0 | 0 | 0 |
