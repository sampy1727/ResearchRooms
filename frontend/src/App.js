import React, { useState, useEffect, useRef, useCallback } from 'react';

const API_URL = 'http://localhost:3001';
const WS_URL = 'ws://localhost:3001';

// Room themes with different colors
const roomThemes = {
  oops: {
    gradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%)',
    cardBg: 'rgba(102, 126, 234, 0.15)',
    accent: '#667eea',
    accentLight: 'rgba(102, 126, 234, 0.2)',
    name: 'OOP Concepts',
    icon: '💻',
    description: 'Discussing classes, objects, inheritance, and polymorphism',
    particleColor: '#667eea'
  },
  dsa: {
    gradient: 'linear-gradient(135deg, #11998e 0%, #38ef7d 50%, #0fd850 100%)',
    cardBg: 'rgba(17, 153, 142, 0.15)',
    accent: '#11998e',
    accentLight: 'rgba(17, 153, 142, 0.2)',
    name: 'Data Structures',
    icon: '📊',
    description: 'Algorithms and data structures discussions',
    particleColor: '#11998e'
  },
  webdev: {
    gradient: 'linear-gradient(135deg, #f46b45 0%, #eea849 50%, #f46b45 100%)',
    cardBg: 'rgba(244, 107, 69, 0.15)',
    accent: '#f46b45',
    accentLight: 'rgba(244, 107, 69, 0.2)',
    name: 'Web Development',
    icon: '🌐',
    description: 'Frontend and backend web technologies',
    particleColor: '#f46b45'
  }
};

// Floating Particles Component
const FloatingParticles = ({ color, count = 20 }) => {
  const particles = Array.from({ length: count }, (_, i) => ({
    id: i,
    size: Math.random() * 4 + 2,
    left: `${Math.random() * 100}%`,
    top: `${Math.random() * 100}%`,
    opacity: Math.random() * 0.3 + 0.1,
    animationDuration: `${Math.random() * 10 + 15}s`,
    animationDelay: `${Math.random() * 10}s`
  }));

  return (
    <div style={{ 
      position: 'absolute', 
      inset: 0, 
      overflow: 'hidden', 
      pointerEvents: 'none',
      zIndex: 0
    }}>
      <style>{
        `@keyframes float {
          0% { transform: translateY(100vh) rotate(0deg); }
          100% { transform: translateY(-100vh) rotate(360deg); }
        }`
      }</style>
      {particles.map(particle => (
        <div
          key={particle.id}
          style={{
            position: 'absolute',
            width: `${particle.size}px`,
            height: `${particle.size}px`,
            background: color,
            borderRadius: '50%',
            left: particle.left,
            top: particle.top,
            opacity: particle.opacity,
            animation: `float ${particle.animationDuration} infinite linear`,
            animationDelay: particle.animationDelay,
            willChange: 'transform, opacity'
          }}
        />
      ))}
    </div>
  );
};

// Loading Spinner Component
const LoadingSpinner = ({ size = 20, color = '#ffffff' }) => (
  <div style={{
    width: size,
    height: size,
    border: `2px solid ${color}20`,
    borderTopColor: color,
    borderRadius: '50%',
    animation: 'spin 1s linear infinite'
  }} />
);

function App() {
  const [currentView, setCurrentView] = useState('auth'); // 'auth', 'lobby', or 'chatroom'
  const [username, setUsername] = useState('');
  const [rooms, setRooms] = useState([]);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isConnected, setIsConnected] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [typingMessage, setTypingMessage] = useState('');
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [isSending, setIsSending] = useState(false);
  const [showCreateRoomModal, setShowCreateRoomModal] = useState(false);
  const [siteCount, setSiteCount] = useState(1); // Track number of site fields
  
  const wsRef = useRef(null);
  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const messageInputRef = useRef(null);
  
  // Refs for create room form
  const roomNameRef = useRef(null);
  const roomSubjectRef = useRef(null);
  const roomDescriptionRef = useRef(null);
  const siteRefsName = useRef([]);
  const siteRefsUrl = useRef([]);

  // Get current theme based on room
  const getCurrentTheme = () => {
    if (!currentRoom) return roomThemes.oops;
    return roomThemes[currentRoom.id] || roomThemes.oops;
  };

  const currentTheme = getCurrentTheme();

  // Fetch available rooms on component mount
  useEffect(() => {
    fetch(`${API_URL}/api/rooms`)
      .then(res => res.json())
      .then(data => setRooms(data))
      .catch(err => console.error('Error fetching rooms:', err));
  }, []);

  // Initialize WebSocket connection
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    
    ws.onopen = () => {
      console.log('Connected to WebSocket server');
      setIsConnected(true);
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      handleWebSocketMessage(data);
    };

    ws.onclose = () => {
      console.log('Disconnected from WebSocket server');
      setIsConnected(false);
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };

    wsRef.current = ws;

    return () => {
      ws.close();
    };
  }, []);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleWebSocketMessage = (data) => {
    console.log('Received message:', data);
    
    switch (data.type) {
      case 'connectionEstablished':
        console.log('Connection established, showing lobby');
        setCurrentView('lobby');
        break;
        
      case 'usernameSet':
        console.log('Username set successfully');
        setCurrentView('lobby');
        break;
      
      case 'roomJoined':
        setCurrentRoom(data.room);
        setMessages([]);
        setCurrentView('chatroom');
        break;
      
      case 'typing':
        setIsTyping(data.isTyping);
        if (data.isTyping) {
          setTypingMessage(`${data.sender} is typing...`);
        } else {
          setTypingMessage('');
        }
        break;
        
      case 'messageUpdate':
        setMessages(prev => {
          const newMessages = [...prev];
          const lastMessage = newMessages[newMessages.length - 1];
          
          if (lastMessage && lastMessage.isAgent && data.isPartial) {
            // Update the last message
            return [...newMessages.slice(0, -1), {
              ...lastMessage,
              message: data.message
            }];
          }
          
          // Add as new message
          return [...prev, {
            sender: data.sender,
            message: data.message,
            isAgent: data.isAgent,
            timestamp: data.timestamp,
            isPartial: data.isPartial
          }];
        });
        break;
      
      case 'message':
        setMessages(prev => [...prev, {
          sender: data.sender,
          message: data.message,
          isAgent: data.isAgent,
          timestamp: data.timestamp,
          isPartial: false
        }]);
        break;
      
      case 'userJoined':
        setMessages(prev => [...prev, {
          type: 'system',
          message: `${data.username} joined the room`,
          timestamp: data.timestamp
        }]);
        break;
      
      case 'userLeft':
        setMessages(prev => [...prev, {
          type: 'system',
          message: `${data.username} left the room`,
          timestamp: data.timestamp
        }]);
        break;
      
      case 'error':
        alert(data.message);
        break;
      
      default:
        console.log('Unknown message type:', data.type);
    }
  };

  const handleSetUsername = (e) => {
    e.preventDefault();
    if (username.trim() && wsRef.current && isConnected) {
      wsRef.current.send(JSON.stringify({
        type: 'setUsername',
        username: username.trim()
      }));
    }
  };

  const handleJoinRoom = (roomId) => {
    if (wsRef.current && isConnected && username) {
      wsRef.current.send(JSON.stringify({
        type: 'joinRoom',
        roomId: roomId
      }));
    } else {
      alert('Please enter a username first');
    }
  };

  const handleSendMessage = (e) => {
    e.preventDefault();
    
    // Get message from ref (uncontrolled input)
    const message = messageInputRef.current?.value || '';
    
    if (!message.trim() || !wsRef.current) return;
    
    wsRef.current.send(JSON.stringify({
      type: 'chatMessage',
      message: message.trim()
    }));
    
    // Clear the input directly
    if (messageInputRef.current) {
      messageInputRef.current.value = '';
    }
  };

  const handleLeaveRoom = () => {
    setCurrentView('lobby');
    setCurrentRoom(null);
    setMessages([]);
  };

  // Handle creating a custom room
  const handleCreateRoom = async (e) => {
    e.preventDefault();
    
    try {
      // Get values from refs
      const name = roomNameRef.current?.value?.trim() || '';
      const subject = roomSubjectRef.current?.value?.trim() || '';
      const description = roomDescriptionRef.current?.value?.trim() || '';
      
      // Validate required fields
      if (!name || !subject || !description) {
        alert('Please fill in all required fields (Room Name, Subject, and Description)');
        return;
      }
      
      if (name.length < 3) {
        alert('Room name must be at least 3 characters long');
        return;
      }
      
      // Get reliable sites
      const reliableSites = [];
      for (let i = 0; i < siteCount; i++) {
        const siteName = siteRefsName.current[i]?.value?.trim() || '';
        const siteUrl = siteRefsUrl.current[i]?.value?.trim() || '';
        if (siteName && siteUrl) {
          reliableSites.push({ name: siteName, url: siteUrl });
        }
      }
      
      const roomData = {
        name,
        subject,
        description,
        reliableSites
      };
      
      console.log('Creating room with data:', roomData);
      
      const response = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(roomData)
      });
      
      const data = await response.json();
      console.log('Server response:', data);
      
      if (response.ok) {
        // Add the new room to the rooms list
        setRooms(prev => [...prev, data.room]);
        
        // Reset form and close modal
        if (roomNameRef.current) roomNameRef.current.value = '';
        if (roomSubjectRef.current) roomSubjectRef.current.value = '';
        if (roomDescriptionRef.current) roomDescriptionRef.current.value = '';
        setSiteCount(1);
        siteRefsName.current = [];
        siteRefsUrl.current = [];
        setShowCreateRoomModal(false);
        
        alert('Room created successfully!');
      } else {
        alert(data.error || 'Failed to create room');
      }
    } catch (error) {
      console.error('Error creating room:', error);
      alert('Failed to create room. Please try again.');
    }
  };

  // Add a new reliable site field
  const addReliableSite = () => {
    setSiteCount(prev => prev + 1);
  };

  // Remove a reliable site field
  const removeReliableSite = (index) => {
    // Remove the refs at this index
    siteRefsName.current.splice(index, 1);
    siteRefsUrl.current.splice(index, 1);
    setSiteCount(prev => prev - 1);
  };

  // Removed handleInputChange - using uncontrolled input with ref for better performance

  // Lobby Component
  const Lobby = () => (
    <div style={{
      minHeight: '100vh',
      padding: '40px 20px',
      background: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)',
      position: 'relative',
      overflow: 'hidden',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }}>
      <FloatingParticles color="rgba(15, 23, 42, 0.1)" count={20} />
      
      <div style={{
        maxWidth: '1200px',
        margin: '0 auto',
        position: 'relative',
        zIndex: 1,
        width: '100%',
        padding: '0 20px'
      }}>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '40px'
        }}>
          <h1 style={{
            color: '#1e293b',
            fontSize: '2.5rem',
            margin: 0,
            fontWeight: '800',
            background: 'linear-gradient(135deg, #1e293b, #475569)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent'
          }}>
            Available Research Rooms
          </h1>
          
          <button
            onClick={() => setShowCreateRoomModal(true)}
            style={{
              padding: '12px 24px',
              background: 'linear-gradient(135deg, #667eea, #764ba2)',
              color: 'white',
              border: 'none',
              borderRadius: '12px',
              fontSize: '16px',
              fontWeight: '600',
              cursor: 'pointer',
              transition: 'all 0.3s ease',
              boxShadow: '0 4px 15px rgba(102, 126, 234, 0.3)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
            onMouseEnter={(e) => {
              e.target.style.transform = 'translateY(-2px)';
              e.target.style.boxShadow = '0 6px 20px rgba(102, 126, 234, 0.4)';
            }}
            onMouseLeave={(e) => {
              e.target.style.transform = 'translateY(0)';
              e.target.style.boxShadow = '0 4px 15px rgba(102, 126, 234, 0.3)';
            }}
          >
            <span style={{ fontSize: '20px' }}>+</span>
            <span>Create Room</span>
          </button>
        </div>
        
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: '24px',
          maxWidth: '1200px',
          margin: '0 auto'
        }}>
          {rooms.map(room => {
            const theme = roomThemes[room.id] || roomThemes.oops;
            return (
              <div 
                key={room.id}
                onClick={() => handleJoinRoom(room.id)}
                style={{
                  background: 'rgba(255, 255, 255, 0.95)',
                  borderRadius: '20px',
                  padding: '30px',
                  boxShadow: '0 10px 25px rgba(0, 0, 0, 0.05)',
                  cursor: 'pointer',
                  transition: 'all 0.3s ease',
                  border: '2px solid #e2e8f0',
                  position: 'relative',
                  overflow: 'hidden',
                  ':hover': {
                    transform: 'translateY(-5px)',
                    boxShadow: `0 15px 30px ${theme.accentLight}`,
                    borderColor: theme.accent
                  }
                }}
              >
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: '8px',
                  background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentLight})`
                }} />
                
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  marginBottom: '20px'
                }}>
                  <div style={{
                    width: '60px',
                    height: '60px',
                    borderRadius: '16px',
                    background: `linear-gradient(135deg, ${theme.accent}, ${theme.accentLight})`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'white',
                    fontSize: '28px',
                    flexShrink: 0
                  }}>
                    {theme.icon}
                  </div>
                  
                  <h3 style={{
                    margin: 0,
                    color: theme.accent,
                    fontSize: '22px',
                    fontWeight: '700'
                  }}>
                    {room.name || theme.name}
                  </h3>
                </div>
                
                <p style={{
                  color: '#475569',
                  margin: '12px 0 0 0',
                  fontSize: '15px',
                  lineHeight: '1.6'
                }}>
                  {room.description || theme.description}
                </p>
                
                {room.agent?.reliableSites?.length > 0 && (
                  <div style={{ marginTop: '16px' }}>
                    <p style={{
                      fontSize: '13px',
                      color: theme.accent,
                      margin: '0 0 8px 0',
                      fontWeight: '600'
                    }}>
                      Reliable Sources:
                    </p>
                    <div style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px'
                    }}>
                      {room.agent.reliableSites.slice(0, 3).map((site, idx) => (
                        <span key={idx} style={{
                          background: theme.accentLight,
                          color: theme.accent,
                          padding: '4px 10px',
                          borderRadius: '12px',
                          fontSize: '12px',
                          fontWeight: '600'
                        }}>
                          {site.name}
                        </span>
                      ))}
                      {room.agent.reliableSites.length > 3 && (
                        <span style={{
                          background: 'rgba(0,0,0,0.05)',
                          color: '#64748b',
                          padding: '4px 10px',
                          borderRadius: '12px',
                          fontSize: '12px',
                          fontWeight: '600'
                        }}>
                          +{room.agent.reliableSites.length - 3} more
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      
      {/* Create Room Modal */}
      {showCreateRoomModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px'
        }}
        onClick={() => setShowCreateRoomModal(false)}
        >
          <div style={{
            background: 'white',
            borderRadius: '20px',
            padding: '40px',
            maxWidth: '600px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            boxShadow: '0 20px 60px rgba(0, 0, 0, 0.3)',
            animation: 'fadeInUp 0.3s ease-out'
          }}
          onClick={(e) => e.stopPropagation()}
          >
            <h2 style={{
              margin: '0 0 24px 0',
              fontSize: '28px',
              fontWeight: '700',
              color: '#1e293b'
            }}>
              Create Custom Room
            </h2>
            
            <form onSubmit={handleCreateRoom}>
              <div style={{ marginBottom: '20px' }}>
                <label style={{
                  display: 'block',
                  marginBottom: '8px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: '#475569'
                }}>
                  Room Name *
                </label>
                <input
                  ref={roomNameRef}
                  type="text"
                  required
                  placeholder="e.g., Machine Learning Study Group"
                  autoComplete="off"
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: '2px solid #e2e8f0',
                    fontSize: '15px',
                    outline: 'none',
                    transition: 'all 0.3s ease',
                    fontFamily: 'inherit'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#667eea';
                    e.target.style.boxShadow = '0 0 0 4px rgba(102, 126, 234, 0.1)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = '#e2e8f0';
                    e.target.style.boxShadow = 'none';
                  }}
                />
              </div>
              
              <div style={{ marginBottom: '20px' }}>
                <label style={{
                  display: 'block',
                  marginBottom: '8px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: '#475569'
                }}>
                  Subject *
                </label>
                <input
                  ref={roomSubjectRef}
                  type="text"
                  required
                  placeholder="e.g., Machine Learning"
                  autoComplete="off"
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: '2px solid #e2e8f0',
                    fontSize: '15px',
                    outline: 'none',
                    transition: 'all 0.3s ease',
                    fontFamily: 'inherit'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#667eea';
                    e.target.style.boxShadow = '0 0 0 4px rgba(102, 126, 234, 0.1)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = '#e2e8f0';
                    e.target.style.boxShadow = 'none';
                  }}
                />
              </div>
              
              <div style={{ marginBottom: '20px' }}>
                <label style={{
                  display: 'block',
                  marginBottom: '8px',
                  fontSize: '14px',
                  fontWeight: '600',
                  color: '#475569'
                }}>
                  Description *
                </label>
                <textarea
                  ref={roomDescriptionRef}
                  required
                  placeholder="Describe what this room is about..."
                  rows={3}
                  autoComplete="off"
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: '2px solid #e2e8f0',
                    fontSize: '15px',
                    outline: 'none',
                    transition: 'all 0.3s ease',
                    fontFamily: 'inherit',
                    resize: 'vertical'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#667eea';
                    e.target.style.boxShadow = '0 0 0 4px rgba(102, 126, 234, 0.1)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = '#e2e8f0';
                    e.target.style.boxShadow = 'none';
                  }}
                />
              </div>
              
              <div style={{ marginBottom: '24px' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '12px'
                }}>
                  <label style={{
                    fontSize: '14px',
                    fontWeight: '600',
                    color: '#475569'
                  }}>
                    Reliable Sources (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={addReliableSite}
                    style={{
                      padding: '6px 12px',
                      background: '#f1f5f9',
                      color: '#475569',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '13px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                    onMouseEnter={(e) => {
                      e.target.style.background = '#e2e8f0';
                    }}
                    onMouseLeave={(e) => {
                      e.target.style.background = '#f1f5f9';
                    }}
                  >
                    + Add Site
                  </button>
                </div>
                
                {Array.from({ length: siteCount }).map((_, index) => (
                  <div key={index} style={{
                    marginBottom: '12px',
                    padding: '16px',
                    background: '#f8fafc',
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0'
                  }}>
                    <div style={{ marginBottom: '10px' }}>
                      <input
                        ref={(el) => (siteRefsName.current[index] = el)}
                        type="text"
                        placeholder="Site name (e.g., Wikipedia)"
                        autoComplete="off"
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          fontSize: '14px',
                          outline: 'none',
                          background: 'white',
                          fontFamily: 'inherit'
                        }}
                      />
                    </div>
                    <div style={{
                      display: 'flex',
                      gap: '8px'
                    }}>
                      <input
                        ref={(el) => (siteRefsUrl.current[index] = el)}
                        type="url"
                        placeholder="URL (e.g., https://wikipedia.org)"
                        autoComplete="off"
                        style={{
                          flex: 1,
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          fontSize: '14px',
                          outline: 'none',
                          background: 'white',
                          fontFamily: 'inherit'
                        }}
                      />
                      {siteCount > 1 && (
                        <button
                          type="button"
                          onClick={() => removeReliableSite(index)}
                          style={{
                            padding: '10px 12px',
                            background: '#fee2e2',
                            color: '#dc2626',
                            border: 'none',
                            borderRadius: '8px',
                            fontSize: '14px',
                            fontWeight: '600',
                            cursor: 'pointer',
                            transition: 'all 0.2s ease'
                          }}
                          onMouseEnter={(e) => {
                            e.target.style.background = '#fecaca';
                          }}
                          onMouseLeave={(e) => {
                            e.target.style.background = '#fee2e2';
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              
              <div style={{
                display: 'flex',
                gap: '12px',
                justifyContent: 'flex-end'
              }}>
                <button
                  type="button"
                  onClick={() => setShowCreateRoomModal(false)}
                  style={{
                    padding: '12px 24px',
                    background: '#f1f5f9',
                    color: '#475569',
                    border: 'none',
                    borderRadius: '10px',
                    fontSize: '15px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.target.style.background = '#e2e8f0';
                  }}
                  onMouseLeave={(e) => {
                    e.target.style.background = '#f1f5f9';
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    padding: '12px 24px',
                    background: 'linear-gradient(135deg, #667eea, #764ba2)',
                    color: 'white',
                    border: 'none',
                    borderRadius: '10px',
                    fontSize: '15px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    transition: 'all 0.3s ease',
                    boxShadow: '0 4px 15px rgba(102, 126, 234, 0.3)'
                  }}
                  onMouseEnter={(e) => {
                    e.target.style.transform = 'translateY(-2px)';
                    e.target.style.boxShadow = '0 6px 20px rgba(102, 126, 234, 0.4)';
                  }}
                  onMouseLeave={(e) => {
                    e.target.style.transform = 'translateY(0)';
                    e.target.style.boxShadow = '0 4px 15px rgba(102, 126, 234, 0.3)';
                  }}
                >
                  Create Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  // ChatRoom Component
  const ChatRoom = () => (
    <div className="min-h-screen bg-gray-100 flex flex-col">
      {/* Header */}
      <div className="bg-indigo-600 text-white p-4 shadow-lg">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold">{currentRoom?.name}</h2>
            <p className="text-indigo-200 text-sm">Agent: {currentRoom?.agent.name}</p>
          </div>
          <button
            onClick={handleLeaveRoom}
            className="px-4 py-2 bg-white text-indigo-600 rounded-lg hover:bg-indigo-50 transition-colors font-medium"
          >
            Leave Room
          </button>
        </div>
      </div>

      {/* Reliable Sites Panel */}
      <div className="bg-yellow-50 border-b border-yellow-200 p-4">
        <div className="max-w-6xl mx-auto">
          <h3 className="font-bold text-yellow-900 mb-2 flex items-center">
            <span className="mr-2">📚</span>
            Reliable Research Sites
          </h3>
          <div className="flex flex-wrap gap-2">
            {currentRoom?.agent.reliableSites.map((site, index) => (
              <a
                key={index}
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center px-3 py-1 bg-white border border-yellow-300 rounded-full text-sm text-yellow-900 hover:bg-yellow-100 transition-colors"
              >
                <span className="mr-1">🔗</span>
                {site.name}
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="max-w-4xl mx-auto space-y-3">
          {messages.map((msg, index) => {
            if (msg.type === 'system') {
              return (
                <div key={index} className="text-center">
                  <span className="text-xs text-gray-500 bg-gray-200 px-3 py-1 rounded-full">
                    {msg.message}
                  </span>
                </div>
              );
            }

            const isAgent = msg.isAgent;
            const isSelf = msg.isSelf;

            return (
              <div
                key={index}
                className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-md px-4 py-3 rounded-2xl ${
                    isAgent
                      ? 'bg-gradient-to-r from-purple-500 to-indigo-600 text-white'
                      : isSelf
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white border border-gray-200 text-gray-800'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-bold text-sm">
                      {isAgent ? '🤖' : '👤'} {msg.sender}
                    </span>
                    {isAgent && (
                      <span className="text-xs bg-white bg-opacity-20 px-2 py-0.5 rounded-full">
                        AI Agent
                      </span>
                    )}
                  </div>
                  <p className="text-sm leading-relaxed">{msg.message}</p>
                  <p className={`text-xs mt-1 ${isAgent || isSelf ? 'text-white text-opacity-70' : 'text-gray-500'}`}>
                    {new Date(msg.timestamp).toLocaleTimeString()}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Message Input */}
      <div className="bg-white border-t border-gray-200 p-4">
        <form onSubmit={handleSendMessage} className="max-w-4xl mx-auto">
          <div className="flex gap-2">
            <input
              ref={messageInputRef}
              type="text"
              placeholder="Type your message..."
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck="false"
              className="flex-1 px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
            />
            <button
              type="submit"
              className="px-6 py-3 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors font-medium"
            >
              Send
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  // Handle login form submission
  const handleLogin = (e) => {
    e.preventDefault();
    if (username.trim() && wsRef.current) {
      wsRef.current.send(JSON.stringify({
        type: 'setUsername',
        username: username.trim()
      }));
    }
  };

  // Auth View
  if (currentView === 'auth') {
    return (
      <div style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0c4a6e 0%, #0369a1 50%, #0284c7 100%)',
        position: 'relative',
        overflow: 'hidden',
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}>
        <FloatingParticles color="rgba(255, 255, 255, 0.5)" count={15} />
        
        <div style={{
          background: 'rgba(255, 255, 255, 0.95)',
          padding: '40px',
          borderRadius: '20px',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.1)',
          width: '100%',
          maxWidth: '400px',
          textAlign: 'center',
          position: 'relative',
          zIndex: 1,
          animation: 'fadeInUp 0.5s ease-out'
        }}>
          <h2 style={{
            color: currentTheme.accent,
            fontSize: '32px',
            marginBottom: '30px',
            fontWeight: '700'
          }}>Welcome to ResearchRooms</h2>
          
          <form onSubmit={handleLogin}>
            <div style={{ marginBottom: '20px' }}>
              <input
                type="text"
                placeholder="Enter your username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '15px 20px',
                  borderRadius: '12px',
                  border: `2px solid ${isConnected ? '#e2e8f0' : '#f1f5f9'}`,
                  fontSize: '16px',
                  outline: 'none',
                  transition: 'all 0.3s ease',
                  fontFamily: 'inherit'
                }}
              />
            </div>
            
            <button 
              type="submit" 
              disabled={!isConnected || !username.trim()}
              style={{
                width: '100%',
                padding: '15px',
                background: isConnected && username.trim() 
                  ? `linear-gradient(135deg, ${currentTheme.accent}, ${currentTheme.accent}dd)`
                  : '#e2e8f0',
                color: isConnected && username.trim() ? 'white' : '#94a3b8',
                border: 'none',
                borderRadius: '12px',
                fontSize: '16px',
                fontWeight: '600',
                cursor: isConnected && username.trim() ? 'pointer' : 'not-allowed',
                transition: 'all 0.3s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              {isConnected ? (
                <>
                  <span>Enter Lobby</span>
                  <span>→</span>
                </>
              ) : (
                <>
                  <LoadingSpinner size={20} color="#94a3b8" />
                  <span>Connecting...</span>
                </>
              )}
            </button>
          </form>
        </div>
        
        <style>{`
          @keyframes fadeInUp {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  return (
    <div>
      {currentView === 'lobby' ? <Lobby /> : <ChatRoom />}
    </div>
  );
}

export default App;
