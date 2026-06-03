const app = require("./server/app");
const port = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Gym rep counter server running at http://localhost:${port}`);
  });
}

module.exports = app;
