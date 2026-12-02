const { buildSchema, graphql } = require('graphql');

function buatGraphQLHandler({ bacaKos, tulisKos, bacaKamar, toV2Kos, wajibRole }) {
  const schema = buildSchema(`
    type Lokasi {
      lat: Float!
      lng: Float!
    }

    type Kamar {
      id: Int!
      kos_id: Int!
      nomor_kamar: String!
      kapasitas: Int!
      harga_bulanan: Int!
      tersedia: Boolean!
    }

    type Kos {
      id: Int!
      nama_kos: String!
      kategori: String!
      harga_bulanan: Int!
      lokasi: Lokasi!
      kamar: [Kamar!]!
    }

    type Query {
      semuaKos(kategori: String): [Kos!]!
      kosById(id: Int!): Kos
    }

    type Mutation {
      tambahKos(
        nama_kos: String!
        kategori: String!
        harga_bulanan: Int!
        lat: Float
        lng: Float
      ): Kos!
    }
  `);

  const resolver = {
    semuaKos: async ({ kategori }) => {
      const [daftarKos, daftarKamar] = await Promise.all([bacaKos(), bacaKamar()]);
      let hasil = daftarKos.map(toV2Kos);

      if (kategori) {
        hasil = hasil.filter((k) => k.kategori.toLowerCase() === kategori.toLowerCase());
      }

      return hasil.map((kos) => ({
        ...kos,
        kamar: daftarKamar.filter((km) => km.kos_id === kos.id)
      }));
    },

    kosById: async ({ id }) => {
      const [daftarKos, daftarKamar] = await Promise.all([bacaKos(), bacaKamar()]);
      const ditemukan = daftarKos.find((d) => d.id === Number(id));
      if (!ditemukan) return null;

      const kosV2 = toV2Kos(ditemukan);
      return {
        ...kosV2,
        kamar: daftarKamar.filter((km) => km.kos_id === kosV2.id)
      };
    },

    tambahKos: async ({ nama_kos, kategori, harga_bulanan, lat, lng }, context) => {
      wajibRole(context.req, ['admin']);

      const validKategori = ['putra', 'putri', 'campur'];
      if (
        !nama_kos ||
        !nama_kos.trim() ||
        !validKategori.includes(String(kategori).trim().toLowerCase()) ||
        Number(harga_bulanan) <= 0
      ) {
        const err = new Error(
          'Input tidak valid: nama_kos wajib, kategori putra/putri/campur, harga_bulanan > 0'
        );
        err.statusCode = 400;
        throw err;
      }

      const daftarKos = await bacaKos();
      const idBaru = daftarKos.length === 0 ? 1 : Math.max(...daftarKos.map((d) => d.id)) + 1;

      const itemBaru = {
        id: idBaru,
        name: nama_kos.trim(),
        type: kategori.trim().toLowerCase(),
        price: Number(harga_bulanan),
        coordinates: {
          latitude: lat !== undefined && lat !== null ? Number(lat) : -0.844396,
          longitude: lng !== undefined && lng !== null ? Number(lng) : 119.887543
        }
      };

      daftarKos.push(itemBaru);
      await tulisKos(daftarKos);

      return {
        ...toV2Kos(itemBaru),
        kamar: []
      };
    }
  };

  return async function tanganiGraphQL(req, res, bacaBody, kirimJSON, kirimError) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return kirimError(res, 405, 'Endpoint /graphql hanya menerima method POST');
    }

    const body = await bacaBody(req);
    if (!body || typeof body.query !== 'string' || !body.query.trim()) {
      return kirimError(res, 400, 'Body harus berupa JSON yang memiliki field query');
    }

    const hasil = await graphql({
      schema,
      source: body.query,
      rootValue: resolver,
      variableValues: body.variables || {},
      contextValue: { req }
    });

    if (hasil.errors && hasil.errors.length > 0) {
      const authErr = hasil.errors.find(
        (e) =>
          e.originalError &&
          (e.originalError.statusCode === 401 || e.originalError.statusCode === 403)
      );
      if (authErr) {
        return kirimJSON(res, authErr.originalError.statusCode, {
          errors: hasil.errors.map((e) => ({ message: e.message })),
          data: hasil.data || null
        });
      }
    }

    return kirimJSON(res, 200, hasil);
  };
}

module.exports = { buatGraphQLHandler };