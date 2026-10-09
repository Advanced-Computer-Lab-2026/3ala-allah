// Tiny in-memory stand-in for MongoDB so the API tests run anywhere (no mongod download).
// It replaces the static methods our controllers use (find, findById, findOne, distinct,
// aggregate, findOneAndUpdate) with versions that query plain arrays using `mingo`,
// a JS implementation of the MongoDB query language.
const mingo = require('mingo');

const clone = (x) => structuredClone(x);

function chain(promiseFactory) {
  const q = {
    lean: () => q, select: () => q, sort: () => q, populate: () => q, limit: () => q,
    exec: () => promiseFactory(),
    then: (res, rej) => promiseFactory().then(res, rej),
  };
  return q;
}

function applyUpdate(doc, update, isInsert) {
  for (const [k, v] of Object.entries(update.$set || {})) doc[k] = clone(v);
  if (isInsert) for (const [k, v] of Object.entries(update.$setOnInsert || {})) doc[k] = clone(v);
  doc.updated_at = new Date();
  if (isInsert) doc.created_at = doc.updated_at;
}

/** Replace a model's statics with an array-backed store. Returns the array. */
function fake(Model, rows = []) {
  const data = rows.map(clone);
  Model.find = (filter = {}) => chain(async () => mingo.find(data, filter).all().map(clone));
  Model.findOne = (filter = {}) => chain(async () => clone(mingo.find(data, filter).all()[0] ?? null));
  Model.findById = (id) => chain(async () => clone(data.find((d) => String(d._id) === String(id)) ?? null));
  Model.distinct = async (field, filter = {}) => [...new Set(mingo.find(data, filter).all().map((d) => d[field]))];
  Model.aggregate = async (pipeline) => mingo.aggregate(data, pipeline);
  Model.findOneAndUpdate = (filter, update) => chain(async () => {
    let doc = mingo.find(data, filter).all()[0];
    const isInsert = !doc;
    if (isInsert) { doc = { ...filter }; data.push(doc); }
    applyUpdate(doc, update, isInsert);
    return clone(doc);
  });
  return data;
}

module.exports = { fake };
