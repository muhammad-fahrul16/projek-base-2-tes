// =============================================================================
// CLIENT CONSOLE INTERAKTIF (Node.js Terpisah)
// =============================================================================

const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');

const rl = readline.createInterface({ input, output });
const BASE_URL = 'http://localhost:3000/kos';

// Helper pemanggil HTTP API dengan penanganan error aman
async function panggilAPI(endpoint, opsi = {}) {
    try {
        const response = await fetch(endpoint, opsi);
        const textData = await response.text();
        let data = textData ? JSON.parse(textData) : null;

        if (!response.ok) {
            console.log(`\n[Gagal - Status ${response.status}]:`, data?.error || 'Terjadi kesalahan');
            return null;
        }

        return { status: response.status, data };
    } catch (err) {
        console.log(`\n[Koneksi Gagal]: Tidak dapat terhubung ke server (${err.message})`);
        return null;
    }
}

// 1. Tampilkan Semua Kos
async function lihatSemuaKos() {
    console.log('\n--- DAFTAR SELURUH KOS ---');
    const hasil = await panggilAPI(BASE_URL);
    if (hasil && hasil.data) {
        if (hasil.data.length === 0) {
            console.log('Belum ada data kos.');
        } else {
            hasil.data.forEach(item => {
                console.log(`[ID: ${item.id}] ${item.name} | Kota: ${item.city} | Tipe: ${item.type} | Rp${item.price}`);
            });
        }
    }
}

// 2. Tampilkan Detail Kos + Public API
async function lihatDetailKos() {
    const id = await rl.question('\nMasukkan ID Kos yang ingin dilihat detailnya: ');
    console.log(`\nMengambil detail kos ID ${id}...`);
    const hasil = await panggilAPI(`${BASE_URL}/${id}`);
    if (hasil && hasil.data) {
        console.log('\n--- DETAIL KOS & PUBLIC API ---');
        console.log(JSON.stringify(hasil.data, null, 2));
    }
}

// 3. Tambah Kos Baru (POST)
async function tambahKosBaru() {
    console.log('\n--- TAMBAH KOS BARU ---');
    const name = await rl.question('Nama Kos: ');
    const type = await rl.question('Tipe (Putra/Putri/Campur): ');
    const price = await rl.question('Harga per Bulan (angka): ');
    
    // Tambahkan input koordinat di sini agar Anda bisa mengisi sendiri
    const latitude = await rl.question('Latitude (contoh: -0.844396): ');
    const longitude = await rl.question('Longitude (contoh: 119.887543): ');

    const payload = { 
        name, 
        type, 
        price: Number(price),
        latitude: latitude ? Number(latitude) : null,
        longitude: longitude ? Number(longitude) : null
    };

    const hasil = await panggilAPI(BASE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });

    if (hasil) {
        console.log(`\n Berhasil menambah kos (Status ${hasil.status}):`, hasil.data);
    }
}

// 4. Ubah Kos (PUT)
async function ubahKos() {
    console.log('\n--- UBAH DATA KOS ---');
    const id = await rl.question('Masukkan ID Kos yang ingin diubah: ');
    const name = await rl.question('Nama Baru: ');
    const type = await rl.question('Tipe Baru (Putra/Putri/Campur): ');
    const price = await rl.question('Harga Baru (angka): ');
    
    // Input koordinat baru (opsional, bisa dikosongkan jika tidak ingin mengubah titik GPS)
    const latitude = await rl.question('Latitude Baru (kosongkan jika tetap): ');
    const longitude = await rl.question('Longitude Baru (kosongkan jika tetap): ');

    const payload = { 
        name, 
        type, 
        price: Number(price),
        latitude: latitude ? Number(latitude) : null,
        longitude: longitude ? Number(longitude) : null
    };

    const hasil = await panggilAPI(`${BASE_URL}/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });

    if (hasil) {
        console.log(`\nBerhasil memperbarui kos (Status ${hasil.status}):`, hasil.data);
    }
}

// 5. Hapus Kos (DELETE)
async function hapusKos() {
    console.log('\n--- HAPUS KOS ---');
    const id = await rl.question('Masukkan ID Kos yang ingin dihapus: ');
    
    try {
        const response = await fetch(`${BASE_URL}/${id}`, { method: 'DELETE' });
        if (response.status === 204) {
            console.log(`\nBerhasil menghapus kos dengan ID ${id} (Status 204 No Content).`);
        } else {
            const data = await response.json();
            console.log(`\n[Gagal - Status ${response.status}]:`, data.error || 'Gagal menghapus');
        }
    } catch (err) {
        console.log(`\n[Koneksi Gagal]: ${err.message}`);
    }
}

// Menu Utama Loop
async function main() {
    let berjalan = true;
    while (berjalan) {
        console.log('\n========================================');
        console.log('   CLIENT CONSOLE MANAJEMEN KOS-KOSAN   ');
        console.log('========================================');
        console.log('1. Lihat Semua Kos (GET)');
        console.log('2. Lihat Detail Kos + Public API (GET /:id)');
        console.log('3. Tambah Kos Baru (POST)');
        console.log('4. Ubah Data Kos (PUT /:id)');
        console.log('5. Hapus Kos (DELETE /:id)');
        console.log('6. Keluar');
        
        const pilihan = await rl.question('\nPilih menu (1-6): ');

        switch (pilihan.trim()) {
            case '1':
                await lihatSemuaKos();
                break;
            case '2':
                await lihatDetailKos();
                break;
            case '3':
                await tambahKosBaru();
                break;
            case '4':
                await ubahKos();
                break;
            case '5':
                await hapusKos();
                break;
            case '6':
                berjalan = false;
                console.log('\nKeluar dari program. Terima kasih!');
                break;
            default:
                console.log('\nPilihan tidak valid. Silakan pilih 1-6.');
        }
    }
    rl.close();
}

main();