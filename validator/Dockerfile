FROM mcr.microsoft.com/playwright:v1.58.2-noble
WORKDIR /validator
RUN npm init -y && npm install --omit=dev playwright@1.58.2
COPY runner.cjs /validator/runner.cjs
USER pwuser
ENTRYPOINT ["node", "/validator/runner.cjs"]
