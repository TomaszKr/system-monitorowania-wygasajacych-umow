FROM mcr.microsoft.com/playwright:v1.66.0-noble
WORKDIR /e2e
COPY package.json package-lock.json ./
RUN npm ci
COPY playwright.config.ts ./
COPY tests ./tests
CMD ["npx", "playwright", "test"]
