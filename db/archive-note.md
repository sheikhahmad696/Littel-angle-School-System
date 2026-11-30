# About the old `db (1).sql`

The original repo contained a second SQL file, `db (1).sql` (26,668 bytes).
It is **not** used in this rebuild and is not copied here.

It is a MySQL 8.0.45 dump of a different database named `school` (23 tables
with singular names: `student`, `teacher`, `feevoucher`, `studentattendance`,
`feestructure`, `paymenttransaction`, …). It has **no `users` table at all**,
only two rows of data in the whole dump, and it does not match any backend
model in the project. Importing it would create a second, incompatible
database alongside the live one.

If Sofia wants to keep it for reference, it should live in `docs/archive/`
in the repo — never imported. The live schema is `db/schema.sql` only.
