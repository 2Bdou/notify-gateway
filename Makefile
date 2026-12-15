.PHONY: dev start test test-unit test-integration test-workers test-contract test-e2e test-performance test-chaos coverage typecheck lint format docs build deploy docker docker-test helm-lint seed migrate benchmark release

dev:
	npm run dev

start:
	npm run start:node

test:
	npm test

test-unit:
	npm run test:unit

test-integration:
	npm run test:integration

test-workers:
	npm run test:workers

test-contract:
	npm run test:contract

test-e2e:
	npm run test:e2e

test-performance:
	npm run test:performance

test-chaos:
	npm run test:chaos

coverage:
	npm run test:coverage

typecheck:
	npm run typecheck

lint:
	npm run lint

format:
	npm run format

docs:
	npm run docs:generate

build:
	npm run build

deploy:
	npm run deploy

docker:
	docker build -t notify-gateway:test .

docker-test:
	docker run --rm notify-gateway:test npm run test:integration

helm-lint:
	helm lint helm/notify-gateway

seed:
	npm run seed

migrate:
	npm run migrate -- apply

benchmark:
	npm run benchmark

release:
	npm run release
