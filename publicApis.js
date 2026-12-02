// =============================================================================
// MODUL 2 PUBLIC API: NOMINATIM & OVERPASS API (DENGAN TIMEOUT & FALLBACK)
// =============================================================================

const https = require('https');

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

module.exports = {
    ambilDetailWilayahNominatim,
    ambilFasilitasSekitarOverpass
};