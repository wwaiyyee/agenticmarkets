#!/usr/bin/env node
/**
 * Test approval endpoint with different consent combinations
 */

const investigationId = process.argv[2];
const consentToAudit = process.argv[3] === 'true';
const consentToExecution = process.argv[4] === 'true';

if (!investigationId) {
  console.error('Usage: node scripts/test-approval.mjs <investigationId> <consentToAudit:true|false> <consentToExecution:true|false>');
  process.exit(1);
}

const payload = {
  consentToAudit,
  consentToExecution,
};

console.log('Testing approval with:');
console.log('  Investigation ID:', investigationId);
console.log('  Payload:', JSON.stringify(payload, null, 2));
console.log('');

try {
  const response = await fetch(`http://localhost:3000/api/investigations/${investigationId}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Note: This won't have authentication, so it will fail
      // But we can see what the server receives
    },
    body: JSON.stringify(payload),
  });

  console.log('Response status:', response.status);
  const data = await response.json();
  console.log('Response body:', JSON.stringify(data, null, 2));
} catch (error) {
  console.error('Error:', error.message);
}
