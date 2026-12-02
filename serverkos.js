// =============================================================================
// PRAKTIKUM 3: REST API PROVIDER (CORE MODULE NODE.JS)
// =============================================================================

console.log('Stacia Nathalie Rarea - F5512510013');
console.log('Muhammad Fahrul - F5512510018');
console.log('Siti Zahrah R. Nulia - F5512510027');

const http = require('http');
const https = require('https');
const fs = require('fs/promises');
const path = require('path');

const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data', 'kos.json');

// -----------------------------------------------------------------------------
// HELPER PUBLIC API (Nominatim Reverse Geocoding - Perbaikan Mapping Kecamatan)
// -----------------------------------------------------------------------------
function ambilAlamatDariKoordinat(lat, lon) {
    return new Promise((resolve, reject) => {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&addressdetails=1`;
        
        const options = {
            headers: {
                'User-Agent': 'AplikasiManajemenKosPraktikum/1.0'
            }
        };

        https.get(url, options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    if (parsed && parsed.address) {
                        const addr = parsed.address;
                        
                        const kota = addr.city || addr.town || addr.county || 'Palu';
                        // Mengambil kecamatan dari district/municipality agar tidak tertukar dengan kelurahan (suburb)
                        const kecamatan = addr.district || addr.municipality || addr.city_district || 'Kecamatan tidak tercatat';
                        const provinsi = addr.state || 'Sulawesi Tengah';
                        const kodePos = addr.postcode || '-';

                        const customDisplayName = `${kecamatan}, ${kota}, ${provinsi}, ${kodePos}, Indonesia`;

                        resolve({
                            display_name: customDisplayName,
                            kota: kota,
                            kecamatan: kecamatan,
                            provinsi: provinsi,
                            postcode: kodePos
                        });
                    } else {
                        resolve(null);
                    }
                } catch (err) {
                    reject(new Error('Gagal memproses data reverse geocoding'));
                }
            });
        }).on('error', (err) => { reject(err); });
    });
}

// -----------------------------------------------------------------------------
// HELPER RESPONS
// -----------------------------------------------------------------------------
function kirimJSON(res, statusCode, data) {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
}

function kirimError(res, statusCode, pesan) {
    kirimJSON(res, statusCode, { error: pesan });
}

// -----------------------------------------------------------------------------
// HELPER DATA & PERSISTENSI
// -----------------------------------------------------------------------------
async function bacaData() {
    const isi = await fs.readFile(DATA_FILE, 'utf8');
    return JSON.parse(isi);
}

async function simpanData(data) {
    await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
}

// -----------------------------------------------------------------------------
// HELPER REQUEST & VALIDASI BODY ('city' dihapus karena kini otomatis dari API)
// -----------------------------------------------------------------------------
const FIELD_WAJIB = ['name', 'type', 'price'];

function buatError(statusCode, pesan) {
    const err = new Error(pesan);
    err.statusCode = statusCode;
    return err;
}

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

function cekFieldWajib(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        return ['name', 'type', 'price'];
    }

    const kurang = [];

    // 1. Validasi Name
    if (!input.name || typeof input.name !== 'string' || input.name.trim() === '') {
        kurang.push('name');
    }

    // 2. Validasi Type (Harus sesuai pilihan: putra, putri, atau campur)
    const validTypes = ['putra', 'putri', 'campur'];
    if (!input.type || typeof input.type !== 'string' || !validTypes.includes(input.type.trim().toLowerCase())) {
        kurang.push('type (harus Putra/Putri/Campur)');
    }

    // 3. Validasi Price (Harus berupa angka valid dan bernilai positif > 0)
    const nilaiHarga = Number(input.price);
    if (input.price === undefined || input.price === null || input.price === '' || !Number.isFinite(nilaiHarga) || nilaiHarga <= 0) {
        kurang.push('price (harus berupa angka lebih dari 0)');
    }

    return kurang;
}

// -----------------------------------------------------------------------------
// HANDLER ENDPOINT
// -----------------------------------------------------------------------------

// GET /kos (Mendukung query filter ?type=...)
async function daftarkos(req, res, url) {
    let data = await bacaData();
    const tipe = url.searchParams.get('type');

    // Filter berdasarkan type jika ada parameter ?type=...
    if (tipe) {
        data = data.filter((item) => item.type.toLowerCase() === tipe.toLowerCase());
    }

    kirimJSON(res, 200, data);
}

// GET /kos/:id (Menampilkan detail kos + Reverse Geocoding dari Public API)
async function detailkos(req, res, id) {
    const data = await bacaData();
    const item = data.find((d) => d.id === id);
    if (!item) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }

    // Ambil koordinat unik milik kos tersebut dari JSON (dengan pengaman default)
    const lat = item.coordinates ? item.coordinates.latitude : -0.844396;
    const lon = item.coordinates ? item.coordinates.longitude : 119.887543;

    // Panggil Public API secara real-time berdasarkan koordinat unik kos
    let detailAlamatPublik = null;
    try {
        detailAlamatPublik = await ambilAlamatDariKoordinat(lat, lon);
    } catch (err) {
        console.error('Gagal mengambil detail alamat:', err.message);
    }

    // Gabungkan data asli kos dengan hasil terjemahan API
    const responseData = {
        ...item,
        location_detail_from_api: detailAlamatPublik || { message: "Gagal memuat detail wilayah" }
    };

    kirimJSON(res, 200, responseData);
}

// POST /kos
async function tambahkos(req, res) {
    const input = await bacaBody(req);
    const kurang = cekFieldWajib(input);
    if (kurang.length > 0) {
        return kirimError(res, 400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }

    const data = await bacaData();
    const idBaru = data.length === 0 ? 1 : Math.max(...data.map((d) => d.id)) + 1;
    const item = {
        id: idBaru,
        name: input.name.trim(),
        type: input.type.trim(),
        price: Number(input.price),
        coordinates: {
            latitude: input.latitude ? Number(input.latitude) : -0.844396,
            longitude: input.longitude ? Number(input.longitude) : 119.887543
        }
    };

    data.push(item);
    await simpanData(data);

    res.setHeader('Location', `/kos/${idBaru}`);
    kirimJSON(res, 201, item);
}

// PUT /kos/:id
async function ubahkos(req, res, id) {
    const input = await bacaBody(req);
    const data = await bacaData();
    const index = data.findIndex((d) => d.id === id);
    if (index === -1) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }

    const kurang = cekFieldWajib(input);
    if (kurang.length > 0) {
        return kirimError(res, 400, `Field wajib belum diisi: ${kurang.join(', ')}`);
    }

    // Ambil koordinat lama sebagai cadangan yang aman
    const koordinatLama = data[index].coordinates || { latitude: -0.844396, longitude: 119.887543 };

    data[index] = {
        id,
        name: input.name.trim(),
        type: input.type.trim(),
        price: Number(input.price),
        coordinates: {
            latitude: (input.latitude !== null && input.latitude !== undefined && !isNaN(input.latitude)) 
                ? Number(input.latitude) 
                : koordinatLama.latitude,
            longitude: (input.longitude !== null && input.longitude !== undefined && !isNaN(input.longitude)) 
                ? Number(input.longitude) 
                : koordinatLama.longitude
        }
    };

    await simpanData(data);
    kirimJSON(res, 200, data[index]);
}

// DELETE /kos/:id
async function hapuskos(req, res, id) {
    const data = await bacaData();
    const index = data.findIndex((d) => d.id === id);
    if (index === -1) {
        return kirimError(res, 404, `kos dengan id ${id} tidak ditemukan`);
    }

    data.splice(index, 1);
    await simpanData(data);
    res.writeHead(204);
    res.end();
}

// -----------------------------------------------------------------------------
// ROUTER & KERANGKA SERVER
// -----------------------------------------------------------------------------
async function router(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const segmen = url.pathname.split('/').filter(Boolean);

    if (segmen[0] !== 'kos' || segmen.length > 2) {
        return kirimError(res, 404, 'Endpoint tidak ditemukan');
    }

    // Endpoint koleksi: /kos
    if (segmen.length === 1) {
        if (req.method === 'GET') return daftarkos(req, res, url);
        if (req.method === 'POST') return tambahkos(req, res);
        res.setHeader('Allow', 'GET, POST');
        return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
    }

    // Endpoint item: /kos/:id
    const id = Number(segmen[1]);
    if (!Number.isInteger(id) || id < 1) {
        return kirimError(res, 400, 'id harus berupa bilangan bulat positif');
    }

    if (req.method === 'GET') return detailkos(req, res, id);
    if (req.method === 'PUT') return ubahkos(req, res, id);
    if (req.method === 'DELETE') return hapuskos(req, res, id);
    res.setHeader('Allow', 'GET, PUT, DELETE');
    return kirimError(res, 405, `Method ${req.method} tidak didukung pada endpoint ini`);
}

// Inisialisasi HTTP Server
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

// Menjalankan Server
server.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
});