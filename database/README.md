# Database

This directory contains database-related files for the healthcare management application, including schema migrations, database functions, data import scripts, and dataset import workflows.

## Directory Structure

```text
database/
├── schema/
├── migrations/
├── functions/
└── imports/
    ├── public-datasets/
    └── seeds/
```

## Directories

### `schema/`

Contains SQL scripts for the initial database setup and schema creation. Scripts are numbered to define the execution order.

### `migrations/`

Contains version-controlled scripts for creating, modifying, and maintaining the database schema.

Migrations are used to track database changes over time and ensure consistent database structures across development and deployment environments.

### `functions/`

Contains custom database functions, stored procedures, and other database-level logic.

These functions may support application features such as spatial queries, distance calculations, geographic analysis, and other database operations.

### `imports/`

Contains scripts and workflows for importing data into the database.

#### `public-datasets/`

Contains scripts for importing external public datasets, such as road networks, geographic boundaries, healthcare facility locations, and other datasets relevant to the application.

#### `seeds/`

Contains scripts for inserting initial, development, testing, and demonstration data into the database.

## Data Storage

Actual dataset files are stored separately in the root `data/` directory:

- `data/raw/` — Original downloaded datasets preserved in their original formats.
- `data/processed/` — Cleaned, transformed, and prepared datasets ready for database import.

Import scripts within this directory should reference the appropriate dataset files from the `data/` directory.

## Guidelines

- Initial database setup scripts should be executed in numerical order.
- Subsequent database schema changes should be managed through migrations.
- Import scripts should be organized according to their data source and purpose.
- Public dataset imports should document their source, license, and relevant update information.
- Seed data should be reproducible across development and testing environments.
- Database credentials and sensitive information must not be committed to version control.
- Actual database contents and dataset files should not be stored in this directory.
