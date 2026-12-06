#!/usr/bin/env node
/**
 * Quick CLI to check investigation approval state
 * Usage: node scripts/check-investigation.mjs [investigationId]
 */

import { MongoClient } from 'mongodb';
import { config } from 'dotenv';

config();

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error('MONGODB_URI not found in environment');
  process.exit(1);
}

const investigationId = process.argv[2];

const client = new MongoClient(MONGODB_URI);

try {
  await client.connect();
  const db = client.db('aura');
  const collection = db.collection('investigations');

  if (investigationId) {
    // Check specific investigation
    const doc = await collection.findOne({ investigationId });
    
    if (!doc) {
      console.log(`Investigation ${investigationId} not found`);
    } else {
      console.log('\n=== Investigation Details ===');
      console.log('ID:', doc.investigationId);
      console.log('State:', doc.investigationState);
      console.log('Token:', doc.network?.tokenSymbol, doc.network?.tokenAddress);
      console.log('Chain:', doc.network?.chainId);
      console.log('Created:', doc.createdAt);
      console.log('\n=== Approval Status ===');
      console.log('User Approved At:', doc.userApprovedAt || 'NOT APPROVED');
      console.log('User Rejected At:', doc.userRejectedAt || 'NOT REJECTED');
      console.log('Approval Notes:', doc.approvalNotes || 'none');
      
      if (doc.policy) {
        console.log('\n=== Policy Decision ===');
        console.log('Decision:', doc.policy.decision);
        console.log('Analysis Recommendation:', doc.policy.analysisRecommendation);
        console.log('Score:', doc.policy.score);
        console.log('Execution Eligible:', doc.policy.executionEligible);
        console.log('Execution Blockers:', JSON.stringify(doc.policy.executionBlockers, null, 2));
      }
      
      if (doc.execution) {
        console.log('\n=== Execution State ===');
        console.log('State:', doc.executionState);
        console.log('Execution:', JSON.stringify(doc.execution, null, 2));
      }
      
      console.log('\n=== Full Document ===');
      console.log(JSON.stringify(doc, null, 2));
    }
  } else {
    // List recent investigations
    const docs = await collection
      .find({})
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray();
    
    console.log(`\n=== Recent ${docs.length} Investigations ===\n`);
    
    for (const doc of docs) {
      console.log(`${doc.investigationId}`);
      console.log(`  State: ${doc.investigationState}`);
      console.log(`  Token: ${doc.network?.tokenSymbol} (${doc.network?.tokenAddress})`);
      console.log(`  Chain: ${doc.network?.chainId}`);
      console.log(`  Created: ${doc.createdAt}`);
      console.log(`  Approved: ${doc.userApprovedAt ? 'YES at ' + doc.userApprovedAt : 'NO'}`);
      console.log(`  Policy: ${doc.policy?.decision || 'none'} (${doc.policy?.analysisRecommendation || 'none'})`);
      console.log('');
    }
  }
} catch (error) {
  console.error('Error:', error.message);
  process.exit(1);
} finally {
  await client.close();
}
