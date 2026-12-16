# URL Shortener – Containerized API with CI/CD

[![CI/CD](https://github.com/Aachisman/devops-url-shortener/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/Aachisman/devops-url-shortener/actions/workflows/ci-cd.yml)

A small URL shortener API. You send a long URL and get a short code back. Opening the short code redirects to the original URL and counts the click.

The focus of this project is the DevOps side: a production-style Docker image, Docker Compose setup and a CI/CD pipeline that tests the code before publishing the image to Docker Hub.

## Tech Stack

- **App:** Node.js, Express, PostgreSQL
- **Testing:** Jest, Supertest
- **DevOps:** Docker (multi-stage build), Docker Compose, GitHub Actions, Docker Hub

## API

| Method | Endpoint | What it does |
| --- | --- | --- |
| `POST` | `/shorten` | Creates a short code for a URL |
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

The tests use a fake database, so they don't need Postgres.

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
    C --> D[Build Docker image]
    D --> E[Push to Docker Hub<br/>tagged with commit SHA + latest]
```

If the tests fail, no image is built or published. Pull requests run the tests only.

## Design Decisions

- **Multi-stage Docker build:** the first stage installs dependencies, the second copies only what the app needs to run. The final image is smaller and has no dev tools in it.
- **Runs as a non-root user:** if someone breaks into the app, they don't get root inside the container.
- **Container health check:** Docker calls `/health` every 30 seconds and marks the container unhealthy if the app or database stops responding.
- **App waits for the database:** Compose starts the app only after Postgres reports ready (`service_healthy`), and the app also retries the connection on startup.
- **Database not exposed:** Postgres has no public port. Only the app container can reach it.
- **Graceful shutdown:** on `docker stop` (SIGTERM), the app finishes open requests and closes database connections before exiting.
- **Image tags:** each image is tagged with the Git commit SHA, so any version can be traced back to its exact code.
- **Testable design:** the database is passed into the app, so tests can use a fake one instead of real Postgres.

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
