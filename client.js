// =============================================================================
// CLIENT CONSOLE INTERAKTIF (API KEY, LOGIN + SIMPAN TOKEN, & ENDPOINT /V2)
// Disusun oleh: Stacia Nathalie Rarea (F5512510013)
// =============================================================================

const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');

const rl = readline.createInterface({ input, output });
const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000';
const API_KEY = process.env.API_KEY || 'kos-untad-key-2026';

let tokenAktif = null;
let userAktif = null;

async function panggilAPI(pathEndpoint, opsi = {}, wajibAuthToken = false) {
    const headers = {
        'x-api-key': API_KEY,
        ...(opsi.headers || {})
    };

    if (wajibAuthToken) {
        if (!tokenAktif) {
            console.log('\n[Peringatan]: Anda belum login. Pilih menu 1 (Login) terlebih dahulu.');
            return null;
        }
        headers['Authorization'] = `Bearer ${tokenAktif}`;
    }

    try {
        const response = await fetch(`${BASE_URL}${pathEndpoint}`, {
            ...opsi,
            headers
        });

        const teks = await response.text();
        const data = teks ? JSON.parse(teks) : null;

        if (!response.ok) {
            console.log(`\n[Gagal - Status ${response.status}]:`, data?.error || JSON.stringify(data));
            return null;
        }

        return { status: response.status, headers: response.headers, data };
    } catch (err) {
        console.log(`\n[Koneksi Gagal]: ${err.message}`);
        return null;
    }
}

async function menuLogin() {
    console.log('\n--- LOGIN PENGGUNA ---');
    const username = await rl.question('Username: ');
    const password = await rl.question('Password: ');

    const hasil = await panggilAPI('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password })
    });

    if (hasil?.data?.token) {
        tokenAktif = hasil.data.token;
        userAktif = hasil.data.user || { username: username.trim(), role: 'terautentikasi' };
        console.log(`\nLogin berhasil! Sesi aktif: ${userAktif.username} (role: ${userAktif.role}). Token tersimpan.`);
    }
}

async function menuDaftarKosV2() {
    const kategori = await rl.question('\nFilter kategori (putra/putri/campur, kosongkan = semua): ');
    const query = kategori.trim() ? `?kategori=${encodeURIComponent(kategori.trim())}` : '';

    const hasil = await panggilAPI(`/v2/kos${query}`);
    if (hasil?.data) {
        console.log('\n--- DAFTAR KOS (/v2/kos) ---');
        if (hasil.data.length === 0) {
            console.log('Tidak ada data kos.');
            return;
        }
        hasil.data.forEach((item) => {
            console.log(
                `[ID: ${item.id}] ${item.nama_kos} | Kategori: ${item.kategori} | Rp${item.harga_bulanan}/bln | (${item.lokasi?.lat}, ${item.lokasi?.lng})`
            );
        });
    }
}

async function menuDetailKosV2() {
    const id = await rl.question('\nMasukkan ID Kos: ');
    const hasil = await panggilAPI(`/v2/kos/${id.trim()}`);
    if (hasil?.data) {
        console.log('\n--- DETAIL KOS + KAMAR + PUBLIC API (/v2/kos/:id) ---');
        console.log(JSON.stringify(hasil.data, null, 2));
    }
}

async function menuTambahKosV2() {
    console.log('\n--- TAMBAH KOS BARU (/v2/kos) [Memerlukan Token Admin] ---');
    const nama_kos = await rl.question('Nama Kos: ');
    const kategori = await rl.question('Kategori (putra/putri/campur): ');
    const harga_bulanan = await rl.question('Harga per Bulan (angka): ');
    const lat = await rl.question('Latitude (kosongkan = -0.844396): ');
    const lng = await rl.question('Longitude (kosongkan = 119.887543): ');

    const payload = {
        nama_kos: nama_kos.trim(),
        kategori: kategori.trim().toLowerCase(),
        harga_bulanan: Number(harga_bulanan),
        lokasi: {
            lat: lat.trim() ? Number(lat) : -0.844396,
            lng: lng.trim() ? Number(lng) : 119.887543
        }
    };

    const hasil = await panggilAPI(
        '/v2/kos',
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        },
        true
    );

    if (hasil) {
        console.log(`\nBerhasil menambah kos (Status ${hasil.status}):`, hasil.data);
    }
}

async function menuDaftarKamar() {
    const kosId = await rl.question('\nFilter kos_id (kosongkan = semua kamar): ');
    const query = kosId.trim() ? `?kos_id=${encodeURIComponent(kosId.trim())}` : '';
    const hasil = await panggilAPI(`/v2/kamar${query}`);
    if (hasil?.data) {
        console.log('\n--- DAFTAR KAMAR (/v2/kamar) ---');
        console.log(JSON.stringify(hasil.data, null, 2));
    }
}

async function menuCekV1Sunset() {
    const hasil = await panggilAPI('/v1/kos');
    if (hasil) {
        console.log('\n--- CEK VERSI LAMA (/v1/kos) ---');
        console.log('Header Sunset :', hasil.headers.get('Sunset') || '-');
        console.log('Jumlah data   :', Array.isArray(hasil.data) ? hasil.data.length : 0);
    }
}

async function main() {
    let berjalan = true;
    while (berjalan) {
        console.log('\n======================================================');
        console.log('     CLIENT CONSOLE API KOS & KAMAR (UNTAD / PALU)     ');
        console.log(
            `     Status: ${userAktif ? `${userAktif.username} (${userAktif.role})` : 'Belum login'} | API Key aktif`
        );
        console.log('======================================================');
        console.log('1. Login & Simpan Token (POST /login)');
        console.log('2. Lihat Daftar Kos (/v2/kos)');
        console.log('3. Lihat Detail Kos + Kamar + Public API (/v2/kos/:id)');
        console.log('4. Tambah Kos Baru (/v2/kos - Butuh Token Admin)');
        console.log('5. Lihat Daftar Kamar (/v2/kamar)');
        console.log('6. Cek Endpoint Lama /v1/kos & Header Sunset');
        console.log('7. Keluar');

        const pilihan = await rl.question('\nPilih menu (1-7): ');
        switch (pilihan.trim()) {
            case '1':
                await menuLogin();
                break;
            case '2':
                await menuDaftarKosV2();
                break;
            case '3':
                await menuDetailKosV2();
                break;
            case '4':
                await menuTambahKosV2();
                break;
            case '5':
                await menuDaftarKamar();
                break;
            case '6':
                await menuCekV1Sunset();
                break;
            case '7':
                berjalan = false;
                console.log('\nKeluar dari client console.');
                break;
            default:
                console.log('\nPilihan tidak valid.');
        }
    }
    rl.close();
}

main();