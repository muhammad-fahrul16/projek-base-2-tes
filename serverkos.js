// =============================================================================
// FINAL PROJECT REKAYASA API: MANAJEMEN KOS & KAMAR (GABUNGAN + 2 PUBLIC API)
// =============================================================================

console.log('Stacia Nathalie Rarea - F5512510013');
console.log('Muhammad Fahrul - F5512510018');
console.log('Siti Zahrah R. Nulia - F5512510027');

const http = require('http');
const https = require('https');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { buatGraphQLHandler } = require('./graphqlSchema');

const PORT = Number(process.env.PORT || 3000);
const TOKEN_SECRET = process.env.TOKEN_SECRET;
const MASA_TOKEN = 3600;
const V1_BERAKHIR = '2027-06-30T00:00:00Z';

if (!TOKEN_SECRET) {
    console.error('TOKEN_SECRET belum diatur. Jalankan: npm start');
    process.exit(1);
}

const KOS_FILE = path.join(__dirname, 'data', 'kos.json');
const KAMAR_FILE = path.join(__dirname, 'data', 'kamar.json');
const USER_FILE = path.join(__dirname, 'data', 'users.json');
const KEY_FILE = path.join(__dirname, 'data', 'api-keys.json');

// -----------------------------------------------------------------------------
// PUBLIC API: NOMINATIM & OVERPASS API (DENGAN TIMEOUT & FALLBACK)
// -----------------------------------------------------------------------------
function ambilJSONDenganTimeout(urlString, options = {}, timeoutMs = 4500) {
    return new Promise((resolve, reject) => {
        const req = https.get(urlString, options, (res) => {
            let raw = '';
            res.on('data', (chunk) => {
                raw += chunk;
            });
            res.on('end', () => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    return reject(new Error(`HTTP status ${res.statusCode}`));
                }
                try {
                    resolve(JSON.parse(raw));
                } catch {
                    reject(new Error('Format respons bukan JSON valid'));
                }
            });
        });

        req.setTimeout(timeoutMs, () => {
            req.destroy(new Error(`Timeout setelah ${timeoutMs}ms`));
        });

        req.on('error', (err) => reject(err));
    });
}

async function ambilDetailWilayahNominatim(lat, lon) {
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&addressdetails=1`;
        const parsed = await ambilJSONDenganTimeout(url, {
            headers: {
                'User-Agent': 'AplikasiKosUntadPalu/2.0 (f5512510027@untad.ac.id)'
            }
        });

        if (!parsed || !parsed.address) {
            return {
                sumber: 'Nominatim (OpenStreetMap)',
                status: 'fallback',
                pesan: 'Data wilayah tidak ditemukan pada respons Nominatim',
                kota_default: 'Palu',
                provinsi_default: 'Sulawesi Tengah'
            };
        }

        const addr = parsed.address;
        const kota = addr.city || addr.town || addr.county || 'Palu';
        const kecamatan = addr.district || addr.municipality || addr.city_district || 'Kecamatan tidak tercatat';
        const provinsi = addr.state || 'Sulawesi Tengah';
        const kodePos = addr.postcode || '-';

        return {
            sumber: 'Nominatim (OpenStreetMap)',
            status: 'ok',
            display_name: `${kecamatan}, ${kota}, ${provinsi}, ${kodePos}, Indonesia`,
            kecamatan,
            kota,
            provinsi,
            postcode: kodePos
        };
    } catch (err) {
        console.warn('[Fallback Nominatim]:', err.message);
        return {
            sumber: 'Nominatim (OpenStreetMap)',
            status: 'fallback',
            pesan: 'Layanan Nominatim lambat/tidak terjangkau, data utama kos tetap aman',
            kota_default: 'Palu',
            provinsi_default: 'Sulawesi Tengah'
        };
    }
}

async function ambilFasilitasSekitarOverpass(lat, lon, radiusMeter = 700) {
    try {
        const query = `
          [out:json][timeout:4];
          (
            node["amenity"~"restaurant|cafe|fast_food|place_of_worship|pharmacy"](around:${radiusMeter},${lat},${lon});
            node["shop"~"convenience|supermarket|laundry"](around:${radiusMeter},${lat},${lon});
          );
          out body 12;
        `.trim();

        const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
        const parsed = await ambilJSONDenganTimeout(
            url,
            {
                headers: {
                    'User-Agent': 'AplikasiKosUntadPalu/2.0'
                }
            },
            5000
        );

        const elemen = Array.isArray(parsed?.elements) ? parsed.elements : [];
        const fasilitas = elemen.map((el) => ({
            nama: el.tags?.name || 'Fasilitas Tanpa Nama',
            kategori: el.tags?.amenity || el.tags?.shop || 'umum',
            lokasi: {
                lat: el.lat,
                lng: el.lon
            }
        }));

        return {
            sumber: 'Overpass API (OpenStreetMap)',
            status: 'ok',
            radius_meter: radiusMeter,
            jumlah_ditemukan: fasilitas.length,
            fasilitas
        };
    } catch (err) {
        console.warn('[Fallback Overpass]:', err.message);
        return {
            sumber: 'Overpass API (OpenStreetMap)',
            status: 'fallback',
            radius_meter: radiusMeter,
            jumlah_ditemukan: 0,
            fasilitas: [],
            pesan: 'Layanan Overpass lambat/tidak terjangkau, server tetap berjalan normal'
        };
    }
}

// -----------------------------------------------------------------------------
// HELPER RESPONS & ERROR
// -----------------------------------------------------------------------------
function buatError(statusCode, pesan) {
    const err = new Error(pesan);
    err.statusCode = statusCode;
    return err;
}

function kirimJSON(res, statusCode, data, extraHeaders = {}) {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        ...extraHeaders
    });
    res.end(body);
}

function kirimError(res, statusCode, pesan, extraHeaders = {}) {
    kirimJSON(res, statusCode, { error: pesan }, extraHeaders);
}

// -----------------------------------------------------------------------------
// HELPER DATA & PERSISTENSI JSON
// -----------------------------------------------------------------------------
async function bacaKos() {
    const isi = await fs.readFile(KOS_FILE, 'utf8');
    return JSON.parse(isi);
}

async function tulisKos(data) {
    await fs.writeFile(KOS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function bacaKamar() {
    try {
        const isi = await fs.readFile(KAMAR_FILE, 'utf8');
        return JSON.parse(isi);
    } catch (err) {
        if (err.code === 'ENOENT') return [];
        throw err;
    }
}

async function tulisKamar(data) {
    await fs.writeFile(KAMAR_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function toV2Kos(item) {
    const lat = item.coordinates ? item.coordinates.latitude : -0.844396;
    const lng = item.coordinates ? item.coordinates.longitude : 119.887543;
    return {
        id: item.id,
        nama_kos: item.name,
        kategori: item.type,
        harga_bulanan: item.price,
        lokasi: {
            lat,
            lng
        }
    };
}

// -----------------------------------------------------------------------------
// HELPER REQUEST & VALIDASI BODY
// -----------------------------------------------------------------------------
function bacaBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', (chunk) => {
            body += chunk;
        });
        req.on('end', () => {
            if (body === '') return resolve(null);
            try {
                resolve(JSON.parse(body));
            } catch (err) {
                reject(buatError(400, 'Body request bukan JSON yang valid'));
            }
        });
        req.on('error', reject);
    });
}

function cekFieldKos(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return ['nama_kos', 'kategori', 'harga_bulanan'];
    }

    const kurang = [];
    const nama = input.nama_kos !== undefined ? input.nama_kos : input.name;
    const kategori = input.kategori !== undefined ? input.kategori : input.type;
    const harga = input.harga_bulanan !== undefined ? input.harga_bulanan : input.price;

    if (!nama || typeof nama !== 'string' || nama.trim() === '') {
        kurang.push('nama_kos');
    }

    const validKategori = ['putra', 'putri', 'campur'];
    if (!kategori || typeof kategori !== 'string' || !validKategori.includes(kategori.trim().toLowerCase())) {
        kurang.push('kategori (harus putra, putri, atau campur)');
    }

    const nilaiHarga = Number(harga);
    if (harga === undefined || harga === null || harga === '' || !Number.isFinite(nilaiHarga) || nilaiHarga <= 0) {
        kurang.push('harga_bulanan (harus berupa angka lebih dari 0)');
    }

    return kurang;
}

function cekFieldKamar(input, daftarKos) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return ['kos_id', 'nomor_kamar', 'harga_bulanan'];
    }

    const kurang = [];
    const kosId = Number(input.kos_id);
    if (!Number.isInteger(kosId) || kosId < 1 || !daftarKos.some((k) => k.id === kosId)) {
        kurang.push('kos_id (harus merujuk ke id kos yang tersedia)');
    }

    if (!input.nomor_kamar || typeof input.nomor_kamar !== 'string' || input.nomor_kamar.trim() === '') {
        kurang.push('nomor_kamar');
    }

    const harga = Number(input.harga_bulanan);
    if (input.harga_bulanan === undefined || input.harga_bulanan === null || !Number.isFinite(harga) || harga <= 0) {
        kurang.push('harga_bulanan (harus angka lebih dari 0)');
    }

    return kurang;
}

// -----------------------------------------------------------------------------
// KEAMANAN: API KEY, PASSWORD HASH, TOKEN HMAC-SHA256, & ROLE
// -----------------------------------------------------------------------------
async function periksaApiKey(req) {
    const kunci = req.headers['x-api-key'];
    if (!kunci) {
        throw buatError(401, 'API key tidak disertakan. Kirim melalui header x-api-key');
    }

    const isi = await fs.readFile(KEY_FILE, 'utf8');
    const daftarKey = JSON.parse(isi);
    const pemilik = daftarKey.find((k) => k.key === kunci);
    if (!pemilik) {
        throw buatError(401, 'API key tidak dikenal');
    }
    return pemilik;
}

function samaAman(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function passwordCocok(password, user) {
    if (!password || !user || !user.salt || !user.passwordHash) return false;
    const hash = crypto.scryptSync(password, user.salt, 64).toString('hex');
    return samaAman(hash, user.passwordHash);
}

function keBase64Url(data) {
    return Buffer.from(JSON.stringify(data)).toString('base64url');
}

function tandaTangan(teks) {
    return crypto.createHmac('sha256', TOKEN_SECRET).update(teks).digest('base64url');
}

function buatToken(user) {
    const header = keBase64Url({ alg: 'HS256', typ: 'JWT' });
    const payload = keBase64Url({
        sub: String(user.id),
        username: user.username,
        role: user.role,
        exp: Math.floor(Date.now() / 1000) + MASA_TOKEN
    });
    const ttd = tandaTangan(`${header}.${payload}`);
    return `${header}.${payload}.${ttd}`;
}

function bacaToken(token) {
    const bagian = String(token).split('.');
    if (bagian.length !== 3) {
        throw buatError(401, 'Format token tidak valid');
    }

    const [header, payload, ttd] = bagian;
    if (!samaAman(ttd, tandaTangan(`${header}.${payload}`))) {
        throw buatError(401, 'Tanda tangan token tidak cocok');
    }

    let isi;
    try {
        isi = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
        throw buatError(401, 'Payload token tidak valid');
    }

    if (!isi.exp || isi.exp < Math.floor(Date.now() / 1000)) {
        throw buatError(401, 'Token sudah kedaluwarsa, silakan login kembali');
    }
    return isi;
}

function bacaPengguna(req) {
    const nilai = req.headers['authorization'];
    if (!nilai || !nilai.startsWith('Bearer ')) return null;
    return bacaToken(nilai.slice(7).trim());
}

function wajibLogin(req) {
    const pengguna = bacaPengguna(req);
    if (!pengguna) {
        throw buatError(401, 'Anda belum login. Kirim token melalui header Authorization: Bearer <token>');
    }
    return pengguna;
}

function wajibRole(req, roleYangBoleh) {
    const pengguna = wajibLogin(req);
    if (!roleYangBoleh.includes(pengguna.role)) {
        throw buatError(403, `Role '${pengguna.role}' tidak berhak melakukan tindakan ini`);
    }
    return pengguna;
}

async function tanganiLogin(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return kirimError(res, 405, 'Endpoint /login hanya menerima method POST');
    }

    const input = await bacaBody(req);
    if (!input || typeof input.username !== 'string' || typeof input.password !== 'string') {
        return kirimError(res, 400, 'Body harus memuat username dan password');
    }

    const isi = await fs.readFile(USER_FILE, 'utf8');
    const users = JSON.parse(isi);
    const user = users.find((u) => u.username === input.username.trim());
    if (!user || !passwordCocok(input.password, user)) {
        return kirimError(res, 401, 'Username atau password salah');
    }

    return kirimJSON(res, 200, {
        token: buatToken(user),
        tokenType: 'Bearer',
        expiresIn: MASA_TOKEN,
        user: {
            id: user.id,
            username: user.username,
            role: user.role
        }
    });
}

// -----------------------------------------------------------------------------
// HANDLER KOS & KAMAR (/v1 dan /v2 + 2 PUBLIC API)
// -----------------------------------------------------------------------------
async function daftarKosV1(req, res, url) {
    let data = await bacaKos();
    const tipe = url.searchParams.get('type');
    if (tipe) {
        data = data.filter((item) => String(item.type).toLowerCase() === tipe.toLowerCase());
    }
    return kirimJSON(res, 200, data);
}

async function detailKosV1(req, res, id) {
    const data = await bacaKos();
    const item = data.find((d) => d.id === id);
    if (!item) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }
    return kirimJSON(res, 200, item);
}

async function daftarKosV2(req, res, url) {
    let data = await bacaKos();
    const kategori = url.searchParams.get('kategori');
    if (kategori) {
        data = data.filter((item) => String(item.type).toLowerCase() === kategori.toLowerCase());
    }
    return kirimJSON(res, 200, data.map(toV2Kos));
}

async function detailKosV2(req, res, id) {
    const [daftarKos, daftarKamar] = await Promise.all([bacaKos(), bacaKamar()]);
    const item = daftarKos.find((d) => d.id === id);
    if (!item) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }

    const lat = item.coordinates ? item.coordinates.latitude : -0.844396;
    const lon = item.coordinates ? item.coordinates.longitude : 119.887543;

    const [wilayah, fasilitasSekitar] = await Promise.all([
        ambilDetailWilayahNominatim(lat, lon),
        ambilFasilitasSekitarOverpass(lat, lon, 700)
    ]);

    const kamarTerkait = daftarKamar.filter((km) => km.kos_id === id);
    return kirimJSON(res, 200, {
        ...toV2Kos(item),
        kamar: kamarTerkait,
        public_api: {
            nominatim_wilayah: wilayah,
            overpass_fasilitas_sekitar: fasilitasSekitar
        }
    });
}

async function tambahKosV2(req, res) {
    const input = await bacaBody(req);
    const kurang = cekFieldKos(input);
    if (kurang.length > 0) {
        return kirimError(res, 400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }

    const data = await bacaKos();
    const idBaru = data.length === 0 ? 1 : Math.max(...data.map((d) => d.id)) + 1;
    const lat = input.lokasi?.lat !== undefined ? Number(input.lokasi.lat) : (input.latitude ? Number(input.latitude) : -0.844396);
    const lng = input.lokasi?.lng !== undefined ? Number(input.lokasi.lng) : (input.longitude ? Number(input.longitude) : 119.887543);

    const itemBaru = {
        id: idBaru,
        name: String(input.nama_kos || input.name).trim(),
        type: String(input.kategori || input.type).trim().toLowerCase(),
        price: Number(input.harga_bulanan !== undefined ? input.harga_bulanan : input.price),
        coordinates: {
            latitude: Number.isFinite(lat) ? lat : -0.844396,
            longitude: Number.isFinite(lng) ? lng : 119.887543
        }
    };

    data.push(itemBaru);
    await tulisKos(data);

    res.setHeader('Location', `/v2/kos/${idBaru}`);
    return kirimJSON(res, 201, toV2Kos(itemBaru));
}

async function ubahKosV2(req, res, id) {
    const input = await bacaBody(req);
    const data = await bacaKos();
    const index = data.findIndex((d) => d.id === id);
    if (index === -1) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }

    const kurang = cekFieldKos(input);
    if (kurang.length > 0) {
        return kirimError(res, 400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }

    const koordinatLama = data[index].coordinates || { latitude: -0.844396, longitude: 119.887543 };
    const lat = input.lokasi?.lat !== undefined ? Number(input.lokasi.lat) : (input.latitude ?? koordinatLama.latitude);
    const lng = input.lokasi?.lng !== undefined ? Number(input.lokasi.lng) : (input.longitude ?? koordinatLama.longitude);

    data[index] = {
        id,
        name: String(input.nama_kos || input.name).trim(),
        type: String(input.kategori || input.type).trim().toLowerCase(),
        price: Number(input.harga_bulanan !== undefined ? input.harga_bulanan : input.price),
        coordinates: {
            latitude: Number.isFinite(lat) ? lat : koordinatLama.latitude,
            longitude: Number.isFinite(lng) ? lng : koordinatLama.longitude
        }
    };

    await tulisKos(data);
    return kirimJSON(res, 200, toV2Kos(data[index]));
}

async function hapusKosV2(req, res, id) {
    const data = await bacaKos();
    const index = data.findIndex((d) => d.id === id);
    if (index === -1) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }

    data.splice(index, 1);
    await tulisKos(data);
    res.writeHead(204);
    return res.end();
}

async function daftarKamarV2(req, res, url) {
    let kamar = await bacaKamar();
    const kosIdParam = url.searchParams.get('kos_id');
    if (kosIdParam !== null) {
        const kosId = Number(kosIdParam);
        if (!Number.isInteger(kosId) || kosId < 1) {
            return kirimError(res, 400, 'kos_id harus bilangan bulat positif');
        }
        kamar = kamar.filter((k) => k.kos_id === kosId);
    }
    return kirimJSON(res, 200, kamar);
}

async function detailKamarV2(req, res, id) {
    const kamar = await bacaKamar();
    const item = kamar.find((k) => k.id === id);
    if (!item) {
        return kirimError(res, 404, `kamar dengan id ${id} tidak ditemukan`);
    }
    return kirimJSON(res, 200, item);
}

async function tambahKamarV2(req, res) {
    const input = await bacaBody(req);
    const [daftarKamar, daftarKos] = await Promise.all([bacaKamar(), bacaKos()]);
    const kurang = cekFieldKamar(input, daftarKos);
    if (kurang.length > 0) {
        return kirimError(res, 400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }

    const idBaru = daftarKamar.length === 0 ? 1 : Math.max(...daftarKamar.map((k) => k.id)) + 1;
    const kamarBaru = {
        id: idBaru,
        kos_id: Number(input.kos_id),
        nomor_kamar: input.nomor_kamar.trim(),
        kapasitas: input.kapasitas !== undefined ? Number(input.kapasitas) : 1,
        harga_bulanan: Number(input.harga_bulanan),
        tersedia: input.tersedia !== undefined ? Boolean(input.tersedia) : true
    };

    daftarKamar.push(kamarBaru);
    await tulisKamar(daftarKamar);

    res.setHeader('Location', `/v2/kamar/${idBaru}`);
    return kirimJSON(res, 201, kamarBaru);
}

async function ubahKamarV2(req, res, id) {
    const input = await bacaBody(req);
    const [daftarKamar, daftarKos] = await Promise.all([bacaKamar(), bacaKos()]);
    const index = daftarKamar.findIndex((k) => k.id === id);
    if (index === -1) {
        return kirimError(res, 404, `kamar dengan id ${id} tidak ditemukan`);
    }

    const kurang = cekFieldKamar(input, daftarKos);
    if (kurang.length > 0) {
        return kirimError(res, 400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }

    daftarKamar[index] = {
        id,
        kos_id: Number(input.kos_id),
        nomor_kamar: input.nomor_kamar.trim(),
        kapasitas: input.kapasitas !== undefined ? Number(input.kapasitas) : daftarKamar[index].kapasitas,
        harga_bulanan: Number(input.harga_bulanan),
        tersedia: input.tersedia !== undefined ? Boolean(input.tersedia) : daftarKamar[index].tersedia
    };

    await tulisKamar(daftarKamar);
    return kirimJSON(res, 200, daftarKamar[index]);
}

async function hapusKamarV2(req, res, id) {
    const daftarKamar = await bacaKamar();
    const index = daftarKamar.findIndex((k) => k.id === id);
    if (index === -1) {
        return kirimError(res, 404, `kamar dengan id ${id} tidak ditemukan`);
    }

    daftarKamar.splice(index, 1);
    await tulisKamar(daftarKamar);
    res.writeHead(204);
    return res.end();
}

// -----------------------------------------------------------------------------
// ROUTER & KERANGKA SERVER (REST /v1, REST /v2, LOGIN, & GRAPHQL)
// -----------------------------------------------------------------------------
const tanganiGraphQL = buatGraphQLHandler({
    bacaKos,
    tulisKos,
    bacaKamar,
    toV2Kos,
    wajibRole
});

async function router(req, res) {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const segmen = url.pathname.split('/').filter(Boolean);

    const aplikasi = await periksaApiKey(req);
    console.log(`aplikasi: ${aplikasi.client}`);

    if (segmen.length === 1 && segmen[0] === 'login') {
        return tanganiLogin(req, res);
    }

    if (segmen.length === 1 && segmen[0] === 'graphql') {
        return tanganiGraphQL(req, res, bacaBody, kirimJSON, kirimError);
    }

    const versi = segmen[0];
    if (versi !== 'v1' && versi !== 'v2') {
        return kirimError(res, 404, 'Alamat harus diawali /v1 atau /v2');
    }

    const alamat = segmen.slice(1);

    if (versi === 'v1') {
        res.setHeader('Sunset', new Date(V1_BERAKHIR).toUTCString());
        if (alamat[0] !== 'kos' || alamat.length > 2) {
            return kirimError(res, 404, 'Endpoint /v1 tidak ditemukan');
        }
        if (alamat.length === 1) {
            if (req.method === 'GET') return daftarKosV1(req, res, url);
            res.setHeader('Allow', 'GET');
            return kirimError(res, 405, 'Versi /v1 hanya melayani operasi GET');
        }
        const id = Number(alamat[1]);
        if (!Number.isInteger(id) || id < 1) {
            return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
        }
        if (req.method === 'GET') return detailKosV1(req, res, id);
        res.setHeader('Allow', 'GET');
        return kirimError(res, 405, 'Versi /v1 hanya melayani operasi GET');
    }

    if (alamat[0] === 'kos') {
        if (alamat.length === 1) {
            if (req.method === 'GET') return daftarKosV2(req, res, url);
            if (req.method === 'POST') {
                wajibRole(req, ['admin']);
                return tambahKosV2(req, res);
            }
            res.setHeader('Allow', 'GET, POST');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada /v2/kos`);
        }

        if (alamat.length === 2) {
            const id = Number(alamat[1]);
            if (!Number.isInteger(id) || id < 1) {
                return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
            }
            if (req.method === 'GET') return detailKosV2(req, res, id);
            if (req.method === 'PUT') {
                wajibRole(req, ['admin']);
                return ubahKosV2(req, res, id);
            }
            if (req.method === 'DELETE') {
                wajibRole(req, ['admin']);
                return hapusKosV2(req, res, id);
            }
            res.setHeader('Allow', 'GET, PUT, DELETE');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada /v2/kos/:id`);
        }
    }

    if (alamat[0] === 'kamar') {
        if (alamat.length === 1) {
            if (req.method === 'GET') return daftarKamarV2(req, res, url);
            if (req.method === 'POST') {
                wajibRole(req, ['admin']);
                return tambahKamarV2(req, res);
            }
            res.setHeader('Allow', 'GET, POST');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada /v2/kamar`);
        }

        if (alamat.length === 2) {
            const id = Number(alamat[1]);
            if (!Number.isInteger(id) || id < 1) {
                return kirimError(res, 400, 'id kamar harus berupa bilangan bulat positif');
            }
            if (req.method === 'GET') return detailKamarV2(req, res, id);
            if (req.method === 'PUT') {
                wajibRole(req, ['admin']);
                return ubahKamarV2(req, res, id);
            }
            if (req.method === 'DELETE') {
                wajibRole(req, ['admin']);
                return hapusKamarV2(req, res, id);
            }
            res.setHeader('Allow', 'GET, PUT, DELETE');
            return kirimError(res, 405, `Method ${req.method} tidak didukung pada /v2/kamar/:id`);
        }
    }

    return kirimError(res, 404, 'Endpoint tidak ditemukan');
}

const server = http.createServer(async (req, res) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
    try {
        await router(req, res);
    } catch (err) {
        if (err.statusCode) {
            return kirimError(res, err.statusCode, err.message);
        }
        console.error(err);
        kirimError(res, 500, 'Terjadi kesalahan pada server');
    }
});

server.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT} (Gabungan + 2 Public API)`);
});