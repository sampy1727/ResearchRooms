const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());

// Initialize Gemini AI with error handling
if (!process.env.GEMINI_API_KEY) {
  console.warn('WARNING: GEMINI_API_KEY is not set in environment variables');
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');
const model = genAI.getGenerativeModel({ 
  model: 'gemini-2.5-flash',
  generationConfig: {
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
    maxOutputTokens: 1024,
  },
  safetySettings: [
    {
      category: 'HARM_CATEGORY_HARASSMENT',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
    {
      category: 'HARM_CATEGORY_HATE_SPEECH',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
    {
      category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
    {
      category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
      threshold: 'BLOCK_MEDIUM_AND_ABOVE',
    },
  ],
});

// Rate limiting
const rateLimit = new Map();
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 30; // Max requests per minute per user

// Track active AI responses to prevent duplicates
const activeAIResponses = new Map(); // key: userId+roomId, value: timestamp

// Store conversation history for contextualized summaries
const conversationHistory = new Map(); // key: roomId, value: array of messages

// Room data with research agents (now mutable to support custom rooms)
let rooms = [
  {
    id: "oops",
    name: "Object-Oriented Programming",
    description: "Discussing classes, objects, inheritance, and polymorphism.",
    agent: {
      name: "Gemini Coder Pro",
      reliableSites: [
        { name: "GeeksforGeeks OOPs", url: "https://www.geeksforgeeks.org/object-oriented-programming-oops-concept-in-java/" },
        { name: "MDN Web Docs", url: "https://developer.mozilla.org/en-US/docs/Learn/JavaScript/Objects/Object-oriented_JS" },
        { name: "Tutorialspoint (Java)", url: "https://www.tutorialspoint.com/java/java_object_classes.htm" }
      ]
    }
  },
  {
    id: "dbms",
    name: "Database Management Systems",
    description: "Exploring SQL, NoSQL, normalization, and database design.",
    agent: {
      name: "Gemini Data Pro",
      reliableSites: [
        { name: "W3Schools SQL Tutorial", url: "https://www.w3schools.com/sql/" },
        { name: "MongoDB University", url: "https://learn.mongodb.com/" },
        { name: "Guru99 DBMS Tutorial", url: "https://www.guru99.com/what-is-dbms.html" }
      ]
    }
  },
  {
    id: "os",
    name: "Operating Systems",
    description: "Understanding processes, threads, memory management, and scheduling.",
    agent: {
      name: "Gemini System Pro",
      reliableSites: [
        { name: "GeeksforGeeks OS", url: "https://www.geeksforgeeks.org/operating-systems/" },
        { name: "Tutorialspoint OS", url: "https://www.tutorialspoint.com/operating_system/index.htm" },
        { name: "OS Dev Wiki", url: "https://wiki.osdev.org/" }
      ]
    }
  }
];

// Store connected clients with their metadata
const clients = new Map();

// User roles and permissions
const USER_ROLES = {
  ADMIN: 'admin',
  MODERATOR: 'moderator', 
  STUDENT: 'student',
  GUEST: 'guest'
};

const PERMISSIONS = {
  [USER_ROLES.ADMIN]: {
    canDeleteAnyRoom: true,
    canCreateRoom: true,
    canKickUsers: true,
    canViewSummary: true,
    canSendMessage: true
  },
  [USER_ROLES.MODERATOR]: {
    canDeleteAnyRoom: false,
    canCreateRoom: true,
    canKickUsers: true,
    canViewSummary: true,
    canSendMessage: true
  },
  [USER_ROLES.STUDENT]: {
    canDeleteAnyRoom: false,
    canCreateRoom: false,
    canKickUsers: false,
    canViewSummary: true,
    canSendMessage: true
  },
  [USER_ROLES.GUEST]: {
    canDeleteAnyRoom: false,
    canCreateRoom: false,
    canKickUsers: false,
    canViewSummary: false,
    canSendMessage: false
  }
};

// Enhanced user data with roles
const getUserRole = (username) => {
  // Simple role assignment logic - can be enhanced with database
  if (username.includes('admin')) return USER_ROLES.ADMIN;
  if (username.includes('mod')) return USER_ROLES.MODERATOR;
  if (username.includes('guest')) return USER_ROLES.GUEST;
  return USER_ROLES.STUDENT; // Default role
};

const hasPermission = (userRole, permission) => {
  return PERMISSIONS[userRole]?.[permission] || false;
};

// Test endpoint
app.get('/api/test', (req, res) => {
  res.json({ message: 'Backend is working!' });
});

// REST endpoint to get available rooms
app.get('/api/rooms', (req, res) => {
  res.json(rooms);
});

// REST endpoint to generate contextualized summary for a room
app.get('/api/rooms/:roomId/summary', async (req, res) => {
  try {
    const { roomId } = req.params;
    const room = rooms.find(r => r.id === roomId);
    
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }
    
    // For demo purposes, we'll allow summary access
    // In production, you'd extract user info from JWT/session
    const username = req.query.username || 'student_demo';
    const userRole = getUserRole(username);
    
    // Check if user has permission to view summaries
    if (!hasPermission(userRole, 'canViewSummary')) {
      return res.status(403).json({ 
        error: 'You do not have permission to view room summaries',
        requiredRole: 'student or higher'
      });
    }
    
    const roomHistory = conversationHistory.get(roomId) || [];
    
    if (roomHistory.length === 0) {
      return res.json({
        summary: 'No conversation history available for this room yet.',
        messageCount: 0,
        topics: [],
        keyPoints: [],
        userRole: userRole
      });
    }
    
    // Generate contextualized summary using AI
    const summaryPrompt = `You are ${room.agent.name}, a specialized AI research assistant for ${room.name}.

Room Topic: ${room.description}
Available Resources: ${room.agent.reliableSites.map(site => `${site.name}: ${site.url}`).join(', ')}
Requesting User Role: ${userRole}

Conversation History (last 20 messages):
${roomHistory.slice(-20).map(msg => `${msg.sender} (${msg.userRole || 'unknown'}): ${msg.message}`).join('\n')}

Please provide a contextualized summary that includes:
1. Main topics discussed
2. Key learning points
3. Important questions answered
4. Recommended next steps or resources
5. Overall progress in understanding ${room.name}
6. Role-appropriate insights (tailor depth to ${userRole} role)

Keep the summary concise (200-300 words) and educational.`;

    const summaryChat = model.startChat({
      history: [
        {
          role: 'user',
          parts: [{ text: summaryPrompt }],
        },
      ],
      generationConfig: {
        maxOutputTokens: 500,
        temperature: 0.3, // Lower temperature for more factual summaries
      },
    });

    const result = await summaryChat.sendMessage("Generate the summary now");
    const summary = result.response.text();
    
    // Extract topics and key points (simplified approach)
    const topics = [...new Set(roomHistory
      .filter(msg => msg.message.includes('?') || msg.message.length > 50)
      .map(msg => msg.message.split(' ').slice(0, 3).join(' '))
      .slice(0, 5))];
    
    res.json({
      summary: summary,
      messageCount: roomHistory.length,
      topics: topics,
      keyPoints: roomHistory
        .filter(msg => msg.sender !== room.agent.name)
        .map(msg => msg.message)
        .slice(0, 3),
      userRole: userRole,
      lastUpdated: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('Error generating summary:', error);
    res.status(500).json({ 
      error: 'Failed to generate summary',
      details: error.message 
    });
  }
});

// REST endpoint to create a custom room
app.post('/api/rooms', (req, res) => {
  console.log('Received POST /api/rooms request');
  console.log('Request body:', req.body);
  
  try {
    const { name, description, subject, reliableSites } = req.body;
    
    // Validation
    if (!name || !description || !subject) {
      console.log('Validation failed: Missing required fields');
      return res.status(400).json({ 
        error: 'Name, description, and subject are required' 
      });
    }
    
    if (name.trim().length < 3) {
      console.log('Validation failed: Name too short');
      return res.status(400).json({ 
        error: 'Room name must be at least 3 characters long' 
      });
    }
    
    // Generate unique room ID
    const roomId = `custom_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Create new room
    const newRoom = {
      id: roomId,
      name: name.trim(),
      description: description.trim(),
      subject: subject.trim(),
      isCustom: true,
      createdAt: new Date().toISOString(),
      agent: {
        name: `${subject.trim()} Research Assistant`,
        reliableSites: reliableSites && reliableSites.length > 0 
          ? reliableSites.map(site => ({
              name: site.name.trim(),
              url: site.url.trim()
            }))
          : [
              { name: "Google Scholar", url: "https://scholar.google.com/" },
              { name: "Wikipedia", url: "https://en.wikipedia.org/" }
            ]
      }
    };
    
    // Add room to the list
    rooms.push(newRoom);
    
    console.log(`✅ New custom room created: ${newRoom.name} (${roomId})`);
    
    res.status(201).json({ 
      success: true, 
      room: newRoom 
    });
  } catch (error) {
    console.error('❌ Error creating room:', error);
    console.error('Error stack:', error.stack);
    res.status(500).json({ 
      error: 'Failed to create room',
      details: error.message 
    });
  }
});

// REST endpoint to delete a custom room
app.delete('/api/rooms/:roomId', (req, res) => {
  try {
    const { roomId } = req.params;
    
    // Find the room
    const roomIndex = rooms.findIndex(r => r.id === roomId);
    
    if (roomIndex === -1) {
      return res.status(404).json({ error: 'Room not found' });
    }
    
    // Check if it's a custom room (don't allow deleting default rooms)
    if (!rooms[roomIndex].isCustom) {
      return res.status(403).json({ 
        error: 'Cannot delete default rooms' 
      });
    }
    
    // Remove the room
    const deletedRoom = rooms.splice(roomIndex, 1)[0];
    
    // Notify all clients in that room
    clients.forEach((clientData, clientWs) => {
      if (clientData.roomId === roomId) {
        clientWs.send(JSON.stringify({
          type: 'roomDeleted',
          message: 'This room has been deleted',
          timestamp: new Date().toISOString()
        }));
        clientData.roomId = null;
      }
    });
    
    console.log(`Custom room deleted: ${deletedRoom.name} (${roomId})`);
    
    res.json({ 
      success: true, 
      message: 'Room deleted successfully' 
    });
  } catch (error) {
    console.error('Error deleting room:', error);
    res.status(500).json({ 
      error: 'Failed to delete room' 
    });
  }
});

// WebSocket connection handler
wss.on('connection', (ws) => {
  console.log('New client connected');
  
  // Initialize client data with role-based access
  const clientData = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2),
    username: null,
    roomId: null,
    lastActivity: Date.now(),
    isTyping: false,
    role: USER_ROLES.GUEST, // Default role until username is set
    permissions: PERMISSIONS[USER_ROLES.GUEST]
  };
  clients.set(ws, clientData);

  // Send initial connection confirmation
  ws.send(JSON.stringify({
    type: 'connectionEstablished',
    message: 'Successfully connected to WebSocket server',
    timestamp: new Date().toISOString()
  }));
  
  // Handle incoming messages
  ws.on('message', (message) => {
    try {
      clientData.lastActivity = Date.now();
      const data = JSON.parse(message);
      
      // Validate message type and content
      if (data.type === 'chatMessage' && (!data.message || data.message.trim() === '')) {
        ws.send(JSON.stringify({
          type: 'error',
          message: 'Message cannot be empty'
        }));
        return;
      }
      
      handleMessage(ws, data);
    } catch (error) {
      console.error('Error parsing message:', error);
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Invalid message format'
      }));
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Invalid message format',
        timestamp: new Date().toISOString()
      }));
    }
  });

  // Handle client disconnection
  ws.on('close', () => {
    const clientData = clients.get(ws);
    if (clientData) {
      if (clientData.roomId && clientData.username) {
        // Notify room that user left
        broadcastToRoom(clientData.roomId, {
          type: 'userLeft',
          username: clientData.username,
          timestamp: new Date().toISOString()
        }, ws);
      }
      clients.delete(ws);
      console.log('Client disconnected');
    }
  });

  // Handle WebSocket errors
  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    if (clients.has(ws)) {
      clients.delete(ws);
    }
  });

  // Set up ping-pong for connection health check
  const pingInterval = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    } else {
      clearInterval(pingInterval);
    }
  }, 30000);

  ws.on('pong', () => {
    clientData.lastActivity = Date.now();
  });
});

// Clean up inactive connections
setInterval(() => {
  const now = Date.now();
  clients.forEach((clientData, ws) => {
    if (now - clientData.lastActivity > 60000) { // 1 minute timeout
      console.log('Terminating inactive connection');
      ws.terminate();
      clients.delete(ws);
    }
  });
}, 30000);

function handleMessage(ws, data) {
  const clientData = clients.get(ws);

  switch (data.type) {
    case 'setUsername':
      // Assign role based on username
      const userRole = getUserRole(data.username);
      clientData.username = data.username;
      clientData.role = userRole;
      clientData.permissions = PERMISSIONS[userRole];
      
      console.log(`User ${data.username} assigned role: ${userRole}`);
      
      ws.send(JSON.stringify({
        type: 'usernameSet',
        success: true,
        userRole: userRole,
        permissions: clientData.permissions
      }));
      break;

    case 'joinRoom':
      const room = rooms.find(r => r.id === data.roomId);
      if (!room) {
        ws.send(JSON.stringify({
          type: 'error',
          message: 'Room not found'
        }));
        return;
      }

      // Leave previous room if any
      if (clientData.roomId) {
        broadcastToRoom(clientData.roomId, {
          type: 'userLeft',
          username: clientData.username,
          timestamp: new Date().toISOString()
        }, ws);
      }

      // Join new room
      clientData.roomId = data.roomId;

      // Send room info to the user
      ws.send(JSON.stringify({
        type: 'roomJoined',
        room: room
      }));

      // Send welcome message from agent
      setTimeout(() => {
        ws.send(JSON.stringify({
          type: 'message',
          sender: room.agent.name,
          message: `Welcome to ${room.name}! I'm ${room.agent.name}, your research assistant. Below you'll find curated reliable resources to help with your research. Feel free to ask questions!`,
          isAgent: true,
          timestamp: new Date().toISOString()
        }));
      }, 500);

      // Notify others in the room
      broadcastToRoom(data.roomId, {
        type: 'userJoined',
        username: clientData.username,
        timestamp: new Date().toISOString()
      }, ws);
      break;

    case 'chatMessage':
      if (!clientData.roomId || !clientData.username) {
        ws.send(JSON.stringify({
          type: 'error',
          message: 'You must join a room first'
        }));
        return;
      }

      // Check messaging permissions
      if (!hasPermission(clientData.role, 'canSendMessage')) {
        ws.send(JSON.stringify({
          type: 'error',
          message: 'You do not have permission to send messages in this room'
        }));
        return;
      }

      const chatRoom = rooms.find(r => r.id === clientData.roomId); // Renamed to avoid shadowing
      
      // Store message in conversation history
      const roomHistory = conversationHistory.get(clientData.roomId) || [];
      roomHistory.push({
        sender: clientData.username,
        message: data.message,
        timestamp: new Date().toISOString(),
        isAgent: false,
        userRole: clientData.role
      });
      conversationHistory.set(clientData.roomId, roomHistory);
      
      // Broadcast user message to all in room with role info
      broadcastToRoom(clientData.roomId, {
        type: 'message',
        sender: clientData.username,
        message: data.message,
        isAgent: false,
        timestamp: new Date().toISOString(),
        userRole: clientData.role
      });

      // Generate AI agent response using Gemini 2.5 Pro only when explicitly mentioned
      if (data.message && data.message.trim().length > 0) {
        // Check if message mentions @gemini (case insensitive)
        const mentionsGemini = data.message.toLowerCase().includes('@gemini');
        
        if (mentionsGemini) {
          // Remove @gemini from the message before sending to AI
          const cleanedMessage = data.message.replace(/@gemini/gi, '').trim();
          if (cleanedMessage.length > 0) {
            generateAgentResponse(cleanedMessage, chatRoom, clientData.roomId, clientData.id);
          }
        }
      }
      break;

    case 'typing':
      // Handle typing indicator
      if (clientData.roomId && clientData.username) {
        broadcastToRoom(clientData.roomId, {
          type: 'typing',
          username: clientData.username,
          isTyping: data.isTyping || false,
          timestamp: new Date().toISOString()
        }, ws);
      }
      break;

    default:
      console.log('Unknown message type:', data.type);
  }
}

function broadcastToRoom(roomId, message, excludeWs = null) {
  clients.forEach((clientData, clientWs) => {
    if (clientData.roomId === roomId && clientWs !== excludeWs && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(message));
    }
  });
}

async function generateAgentResponse(userMessage, room, roomId, userId) {
  const now = Date.now();
  const responseKey = `${userId}_${roomId}`;
  
  console.log(`[AI] generateAgentResponse called for user ${userId} in room ${roomId}`);
  console.log(`[AI] Message: "${userMessage}"`);
  
  // Check if there's already an active response for this user in this room
  const lastResponseTime = activeAIResponses.get(responseKey);
  if (lastResponseTime && (now - lastResponseTime) < 5000) {
    console.log(`[AI] ⚠️ Duplicate AI response prevented for user: ${userId} (last response was ${now - lastResponseTime}ms ago)`);
    return; // Prevent duplicate within 5 seconds
  }
  
  // Mark this response as active
  activeAIResponses.set(responseKey, now);
  console.log(`[AI] ✅ Processing AI response for user ${userId}`);
  
  // Clean up old entries (older than 5 seconds)
  for (const [key, timestamp] of activeAIResponses.entries()) {
    if (now - timestamp > 5000) {
      activeAIResponses.delete(key);
    }
  }
  
  // Check rate limiting
  const userRequests = rateLimit.get(userId) || [];
  
  // Remove old requests outside the current window
  const recentRequests = userRequests.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW);
  
  if (recentRequests.length >= MAX_REQUESTS_PER_WINDOW) {
    broadcastToRoom(roomId, {
      type: 'message',
      sender: 'System',
      message: 'Rate limit exceeded. Please wait a moment before sending more messages.',
      isAgent: true,
      timestamp: new Date().toISOString()
    });
    return;
  }
  
  // Update rate limit
  recentRequests.push(now);
  rateLimit.set(userId, recentRequests);

  try {
    // Create context-aware prompt for the agent
    const systemPrompt = `You are ${room.agent.name}, a specialized AI research assistant for ${room.name}.
Your role is to help students with their research by:
1. Providing clear, concise explanations
2. Directing them to the curated reliable resources when appropriate
3. Answering questions related to ${room.description}
4. Being encouraging and educational

Available reliable resources for this room:
${room.agent.reliableSites.map(site => `- ${site.name}: ${site.url}`).join('\n')}

Current time: ${new Date().toISOString()}

Keep responses concise (2-3 sentences max) and educational. If the question is complex, recommend specific resources from the list above.

User question: ${userMessage}`;

    // Generate response with streaming
    const chat = model.startChat({
      history: [
        {
          role: 'user',
          parts: [{ text: systemPrompt }],
        },
      ],
      generationConfig: {
        maxOutputTokens: 1000,
      },
      // Enable the URL Context tool so the model can fetch and use content from URLs found in the prompt/history
      tools: [
        {
          "url_context": {}
        }
      ]
    });

    // Send typing indicator
    broadcastToRoom(roomId, {
      type: 'typing',
      isTyping: true,
      sender: room.agent.name
    });

    let fullResponse = '';
    const result = await chat.sendMessageStream(userMessage);
    
    // Handle streaming response - one character at a time
    for await (const chunk of result.stream) {
      const chunkText = chunk.text();
      
      // Process each character with a small delay
      for (const char of chunkText) {
        fullResponse += char;
        
        // Broadcast single character update
        broadcastToRoom(roomId, {
          type: 'messageUpdate',
          sender: room.agent.name,
          message: fullResponse,
          isAgent: true,
          isPartial: true,
          timestamp: new Date().toISOString()
        });
        
        // Add a small delay between characters (30-100ms)
        await new Promise(resolve => setTimeout(resolve, 30 + Math.random() * 70));
      }
    }

    // Send typing indicator off and mark message as complete
    broadcastToRoom(roomId, {
      type: 'typing',
      isTyping: false,
      sender: room.agent.name
    });
    
    // Send final message completion (convert last partial to complete)
    broadcastToRoom(roomId, {
      type: 'messageComplete',
      sender: room.agent.name,
      message: fullResponse,
      isAgent: true,
      timestamp: new Date().toISOString()
    });

    // Store AI response in conversation history
    const aiRoomHistory = conversationHistory.get(roomId) || [];
    aiRoomHistory.push({
      sender: room.agent.name,
      message: fullResponse,
      timestamp: new Date().toISOString(),
      isAgent: true
    });
    conversationHistory.set(roomId, aiRoomHistory);

  } catch (error) {
    console.error('Error generating AI response:', error);
    
    // More detailed error handling
    let errorMessage = 'I encountered an error processing your request. ';
    
    if (error.message.includes('API key')) {
      errorMessage += 'API authentication failed. Please check the server configuration.';
    } else if (error.message.includes('quota')) {
      errorMessage += 'API quota exceeded. Please try again later.';
    } else if (error.message.includes('safety')) {
      errorMessage += 'The content was blocked due to safety concerns.';
    } else {
      errorMessage += 'Please try again later or consult the provided resources.';
    }
    
    // Fallback response if API fails
    const fallbackResponses = [
      "That's an excellent question! I recommend consulting the provided resources for a deeper understanding.",
      "Great inquiry! The reliable sites listed above contain authoritative information on this topic.",
      "Interesting point! For a comprehensive answer, please refer to the curated research materials.",
      errorMessage // Include the specific error message
    ];
    
    const fallbackMessage = fallbackResponses[Math.floor(Math.random() * fallbackResponses.length)];
    
    broadcastToRoom(roomId, {
      type: 'message',
      sender: room.agent.name,
      message: fallbackMessage,
      isAgent: true,
      timestamp: new Date().toISOString()
    });
  }
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});