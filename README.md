# URL Shortener – Containerized API with CI/CD

[![CI/CD](https://github.com/Aachisman/devops-url-shortener/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/Aachisman/devops-url-shortener/actions/workflows/ci-cd.yml)

A small URL shortener API. You send a long URL and get a short code back. Opening the short code redirects to the original URL and counts the click.

The focus of this project is the DevOps side: a production-style Docker image, Docker Compose setup and a CI/CD pipeline that runs unit tests and a full-stack smoke test before publishing the image to Docker Hub.

## Tech Stack

- **App:** Node.js, Express, PostgreSQL
- **Testing:** Jest, Supertest
- **DevOps:** Docker (multi-stage build), Docker Compose, GitHub Actions, Docker Hub

## API

| Method | Endpoint | What it does |
| --- | --- | --- |
| `POST` | `/shorten` | Creates a short code for a URL (limited to 10 per minute per IP) |
| `GET` | `/:code` | Redirects (302) to the original URL and counts the click |
| `GET` | `/stats/:code` | Shows the URL, click count and creation time |
| `GET` | `/health` | Returns `ok` if the app can reach the database |

Example:

```bash
curl -X POST http://localhost:3000/shorten \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'

# {"code":"aB3xK9q","shortUrl":"http://localhost:3000/aB3xK9q"}
```

| Status | When |
| --- | --- |
| `201` | Short link created |
| `302` | Redirect to the original URL |
| `400` | The URL is missing or not http(s) |
| `404` | The code does not exist |
| `429` | Too many links created from this IP in the last minute |
| `503` | `/health` only: the database is unreachable |

## Run Locally

You need **Docker**.

```bash
git clone https://github.com/Aachisman/devops-url-shortener.git
cd devops-url-shortener
cp .env.example .env          # set a password in POSTGRES_PASSWORD
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

The API runs at http://localhost:3000 (the port is set by `APP_PORT` in `.env`).

`docker-compose.dev.yml` builds the image from source. Without it, Compose pulls the published image from Docker Hub instead.

## Run Tests

The unit tests use a fake database, so they don't need Postgres. They cover URL validation, every endpoint, the retry on duplicate codes and the rate limit.

```bash
cd app
npm ci
npm test
```

## CI/CD Pipeline

Every push to `main` runs:

```mermaid
flowchart LR
    A[Push to main] --> B[Install + syntax check]
    B --> C[Unit tests]
    C --> D[Smoke test<br/>app + Postgres in Docker Compose]
    D --> E[Build Docker image]
    E --> F[Push to Docker Hub<br/>tagged with commit SHA + latest]
```

The **smoke test** starts the real image with a real Postgres database, waits for `/health`, creates a short link, checks that it redirects with `302` and that the click was counted. Then it removes the containers and test data.

If any step fails, no image is published. Pull requests run the unit tests and the smoke test but never push an image.

## Design Decisions

- **Multi-stage Docker build:** the first stage installs dependencies, the second copies only what the app needs to run. The final image is smaller and has no dev tools in it.
- **Runs as a non-root user:** if someone breaks into the app, they don't get root inside the container.
- **Container health check:** Docker calls `/health` every 30 seconds and marks the container unhealthy if the app or database stops responding.
- **App waits for the database:** Compose starts the app only after Postgres reports ready (`service_healthy`), and the app also retries the connection on startup.
- **Database not exposed:** Postgres has no public port. Only the app container can reach it.
- **Graceful shutdown:** on `docker stop` (SIGTERM), the app finishes open requests and closes database connections before exiting.
- **Image tags:** each image is tagged with the Git commit SHA, so any version can be traced back to its exact code.
- **Testable design:** the database is passed into the app, so tests can use a fake one instead of real Postgres.
- **Duplicate codes handled safely:** codes are random, so two links can (rarely) get the same one. The database's primary key rejects the duplicate (Postgres error `23505`) and the app retries with a new code, up to 3 times. This stays correct even when many requests arrive at once.
- **Rate limiting:** each IP can create 10 links per minute. Extra requests get `429` and never reach the database. Redirects are not limited. The counts are kept in the app's memory, which works for one container. Several containers would need a shared store such as Redis.

## Project Structure

```
├── app/
│   ├── src/
│   │   ├── app.js        Routes and validation
│   │   ├── db.js         Database connection and table setup
│   │   └── server.js     Starts the app, handles shutdown
│   ├── tests/            Unit tests
│   └── Dockerfile
├── .github/workflows/    CI/CD pipeline
├── docker-compose.yml        App + Postgres
├── docker-compose.dev.yml    Local override: build from source
└── .env.example
```