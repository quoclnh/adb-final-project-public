# OCI Database Deployment & Connection Guide

## Phase 1: Initial Setup (One-Time)

This phase is performed once by the project administrator.

### 1. Create OCI Infrastructure
- Create an OCI VCN and subnet.
- Create an Ubuntu Compute Instance.
- Assign an ephemeral public IPv4 address.
- Configure the network security rules:
    - Allow SSH (TCP 22) from authorized IP addresses.
    - Do not expose PostgreSQL (TCP 5432) publicly.
- Download the SSH private key.

### 2. Connect to the VM

From Windows CMD:

```cmd
ssh -i "%USERPROFILE%\.ssh\healthcare-vm-key.key" ubuntu@129.225.149.58
```

### 3. Install Docker

Install Docker Engine and the Docker Compose plugin using the [official Docker Ubuntu installation guide](https://docs.docker.com/engine/install/ubuntu/).

Enable Docker and allow the Ubuntu user to run it:

```bash
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

Reconnect to SSH to apply the group membership.

Verify:

```bash
docker run hello-world
```

### 4. Deploy the Database

Clone the private GitHub repository:

```bash
git clone https://github.com/quoclnh/adb-final-project.git
cd adb-final-project
```

Create the `.env` file:

```bash
nano .env
```

Add:

```env
POSTGRES_PASSWORD=YOUR_STRONG_PASSWORD
```

Secure the file:

```bash
chmod 600 .env
```

Build and start the database:

```bash
docker compose up -d --build
```

Check the container:

```bash
docker compose ps
docker compose logs --tail=100 healthcare-db
```

Wait for the database initialization to complete successfully.

The initialization script automatically executes:

1. `schema/Schema.sql`
2. All migration scripts (4 for now) in `migrations/`:
    - `migrations/001-create-tables.sql`
    - `migrations/002-add-constraints.sql`
    - `migrations/003-add-indexes.sql`
    - `migrations/004-fix-spatial-coverage-function.sql`
3. `imports/seeds/insert-fake-data.sql`
4. `schema/graph_sql/graph-setup.sql`
5. `schema/graph_sql/graph-population.sql`

The database uses a persistent Docker volume, so restarting the container does not delete its data.

---

## Phase 2: Connect to the OCI Database (Team Members)

This phase is performed by each team member who wants to access the shared database.

### 1. Prepare the SSH Private Key

The project administrator will provide:
- SSH private key (`healthcare-vm-key.key`).
- PostgreSQL database password.

Create the `.ssh` directory in your user profile. There are 2 ways to do this:

1) Using Windows Explorer, navigate to your user profile directory (e.g., `C:\Users\Quoc`) and create a new folder named `.ssh`. The final path should be:

```text
C:\Users\Quoc\.ssh
```

2) Using Windows CMD, run this command:

```cmd
mkdir "%USERPROFILE%\.ssh\"
```

After creating the `.ssh` directory, move the downloaded key file into that directory. The final file path should be:

```text
%USERPROFILE%\.ssh\healthcare-vm-key.key
```

### 2. Establish an SSH Tunnel

Open Windows CMD and execute:

```cmd
ssh -N -o ExitOnForwardFailure=yes -i "%USERPROFILE%\.ssh\healthcare-vm-key.key" -L 5434:172.18.0.2:5432 ubuntu@129.225.149.58
```

Keep this terminal open while using pgAdmin.

### 3. Connect Using pgAdmin 4

Open pgAdmin 4:

1. Right-click **Servers** → **Register** → **Server**.
2. In the General tab:

| Field | Value |
|---|---|
| Name | Healthcare OCI |

3. In the Connection tab:

| Field | Value |
|---|---|
| Host name/address | `127.0.0.1` |
| Port | `5434` |
| Maintenance database | `healthcare_db` |
| Username | `postgres` |
| Password | Provided by administrator |

4. Enable **Save password** if desired.
5. Click **Save**.

### 4. Verify the Connection

Open Query Tool and execute:

```sql
SELECT PostGIS_Full_Version();
```

If the queries execute successfully, the connection is ready.
