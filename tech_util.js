#!/usr/bin/env node
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { matchAndBroadcastBooking } from './Utils/technicianMatching.js';

dotenv.config();

const TECH_ID = '6987602acded137ed4893f18';

async function diagnose(db) {
    console.log('\n=== TECHNICIAN STATUS ===\n');

    const profile = await db.collection('technicianprofiles').findOne({ _id: new mongoose.Types.ObjectId(TECH_ID) });
    const kyc = await db.collection('techniciankycs').findOne({ technicianId: new mongoose.Types.ObjectId(TECH_ID) });

    console.log('Profile:', profile?.workStatus, '| Online:', profile?.availability?.isOnline, '| Training:', profile?.trainingCompleted);
    console.log('KYC:', kyc?.verificationStatus, '| Bank:', kyc?.bankVerified);
    console.log('Skills:', profile?.skills?.map(s => s.serviceId).join(', '));

    const broadcasts = await db.collection('jobbroadcasts').find({
        technicianId: new mongoose.Types.ObjectId(TECH_ID),
        status: 'sent'
    }).toArray();

    console.log(`\n=== ACTIVE JOBS: ${broadcasts.length} ===\n`);

    for (const b of broadcasts) {
        const booking = await db.collection('servicebookings').findOne({ _id: b.bookingId });
        console.log(`Booking: ${b.bookingId}`);
        console.log(`Service: ${booking?.serviceId} | Amount: ₹${booking?.baseAmount}`);
        console.log(`\nUse in Postman:`);
        console.log(`PUT /api/technician/job-broadcast/respond/${b.bookingId}`);
        console.log(`Body: { "status": "accepted" }\n`);
    }
}

async function fixAndBroadcast(db) {
    console.log('\n=== FIXING & BROADCASTING ===\n');

    const booking = await db.collection('servicebookings').findOne({}, { sort: { createdAt: -1 } });
    if (!booking) {
        console.log('❌ No bookings found');
        return;
    }

    console.log('Latest booking:', booking._id);

    // Fix profile
    await db.collection('technicianprofiles').updateOne(
        { _id: new mongoose.Types.ObjectId(TECH_ID) },
        {
            $set: {
                workStatus: 'approved',
                profileComplete: true,
                trainingCompleted: true,
                'availability.isOnline': true,
                skills: [{ serviceId: booking.serviceId, experienceYears: 5 }]
            }
        }
    );

    // Fix KYC
    await db.collection('techniciankycs').updateMany(
        { technicianId: new mongoose.Types.ObjectId(TECH_ID) },
        { $set: { verificationStatus: 'approved', bankVerified: true } }
    );

    // Reset booking
    await db.collection('servicebookings').updateOne(
        { _id: booking._id },
        { $set: { status: 'requested', broadcastedAt: null } }
    );

    console.log('Broadcasting...');
    const result = await matchAndBroadcastBooking(booking._id, null);

    if (result.success && result.count > 0) {
        console.log(`✅ SUCCESS! Job broadcasted to ${result.count} technician(s)`);
        console.log('\nTest: GET /api/technician/job-broadcast/my-jobs');
    } else {
        console.log('❌ Failed:', result.message);
    }
}

async function main() {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        const db = mongoose.connection.db;

        const action = process.argv[2] || 'diagnose';

        if (action === 'fix') {
            await fixAndBroadcast(db);
        }

        await diagnose(db);
        process.exit(0);
    } catch (err) {
        console.error('ERROR:', err.message);
        process.exit(1);
    }
}

main();
