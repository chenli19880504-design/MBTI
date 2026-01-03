const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs').promises;

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static('.'));

// 数据存储（实际应用中应该使用数据库）
let users = [];
let matches = [];

// 获取客户端IP地址的中间件
app.use((req, res, next) => {
    const clientIP = req.headers['x-forwarded-for'] || 
                     req.connection.remoteAddress || 
                     req.socket.remoteAddress ||
                     (req.connection.socket ? req.connection.socket.remoteAddress : null);
    req.clientIP = clientIP;
    next();
});

// API路由

// 提交测试结果
app.post('/api/submit-test', async (req, res) => {
    try {
        const testData = {
            ...req.body,
            ip: req.clientIP,
            timestamp: new Date().toISOString(),
            id: Date.now() + '_' + Math.random().toString(36).substr(2, 9),
            status: 'pending'
        };
        
        users.push(testData);
        
        // 保存到文件（可选）
        await saveDataToFile();
        
        res.json({ 
            success: true, 
            userId: testData.id,
            message: '测试结果提交成功' 
        });
    } catch (error) {
        console.error('提交测试结果失败:', error);
        res.status(500).json({ 
            success: false, 
            message: '服务器错误' 
        });
    }
});

// 检查匹配状态
app.get('/api/check-matching-status', (req, res) => {
    const { userId } = req.query;
    
    const user = users.find(u => u.id === userId);
    if (!user) {
        return res.json({ status: 'not_found' });
    }
    
    // 检查是否有匹配结果
    const match = matches.find(m => 
        (m.user1Id === userId || m.user2Id === userId) && m.status === 'confirmed'
    );
    
    if (match) {
        const friendId = match.user1Id === userId ? match.user2Id : match.user1Id;
        const friend = users.find(u => u.id === friendId);
        
        return res.json({
            status: 'matched',
            matchInfo: {
                friend: {
                    mbti: friend.mbti,
                    gender: friend.gender,
                    age: friend.age,
                    contactType: friend.contactType,
                    contactNumber: friend.contactNumber
                },
                compatibility: match.compatibility || 85,
                analysis: match.analysis || '你们性格互补，能够相互学习和成长。'
            }
        });
    }
    
    res.json({ status: 'pending' });
});

// 取消匹配
app.post('/api/cancel-matching', (req, res) => {
    const { userId } = req.query;
    
    const user = users.find(u => u.id === userId);
    if (user) {
        user.status = 'cancelled';
    }
    
    res.json({ success: true });
});

// 管理后台API

// 获取所有用户数据
app.get('/api/admin/users', (req, res) => {
    res.json(users);
});

// 获取统计数据
app.get('/api/admin/stats', (req, res) => {
    const totalUsers = users.length;
    const pendingMatches = users.filter(u => u.status === 'pending').length;
    const successfulMatches = users.filter(u => u.status === 'matched').length;
    const todayUsers = users.filter(u => {
        const userDate = new Date(u.timestamp);
        const today = new Date();
        return userDate.toDateString() === today.toDateString();
    }).length;
    
    res.json({
        totalUsers,
        pendingMatches,
        successfulMatches,
        todayUsers
    });
});

// 手动匹配用户
app.post('/api/admin/match', (req, res) => {
    const { user1Id, user2Id } = req.body;
    
    const user1 = users.find(u => u.id === user1Id);
    const user2 = users.find(u => u.id === user2Id);
    
    if (!user1 || !user2) {
        return res.status(404).json({ success: false, message: '用户不存在' });
    }
    
    // 创建匹配记录
    const match = {
        id: Date.now() + '_' + Math.random().toString(36).substr(2, 9),
        user1Id,
        user2Id,
        compatibility: calculateCompatibility(user1, user2),
        analysis: generateAnalysis(user1, user2),
        timestamp: new Date().toISOString(),
        status: 'confirmed'
    };
    
    matches.push(match);
    
    // 更新用户状态
    user1.status = 'matched';
    user2.status = 'matched';
    
    res.json({ 
        success: true, 
        match,
        message: '匹配成功' 
    });
});

// 自动匹配
app.post('/api/admin/auto-match', (req, res) => {
    const pendingUsers = users.filter(u => u.status === 'pending');
    const matchResults = [];
    
    // 简单的自动匹配算法
    for (let i = 0; i < pendingUsers.length - 1; i += 2) {
        const user1 = pendingUsers[i];
        const user2 = pendingUsers[i + 1];
        
        const match = {
            id: Date.now() + '_' + Math.random().toString(36).substr(2, 9),
            user1Id: user1.id,
            user2Id: user2.id,
            compatibility: calculateCompatibility(user1, user2),
            analysis: generateAnalysis(user1, user2),
            timestamp: new Date().toISOString(),
            status: 'confirmed'
        };
        
        matches.push(match);
        user1.status = 'matched';
        user2.status = 'matched';
        
        matchResults.push(match);
    }
    
    res.json({ 
        success: true, 
        matches: matchResults,
        message: `成功匹配 ${matchResults.length} 对用户` 
    });
});

// 删除用户
app.delete('/api/admin/users/:id', (req, res) => {
    const userId = req.params.id;
    const userIndex = users.findIndex(u => u.id === userId);
    
    if (userIndex === -1) {
        return res.status(404).json({ success: false, message: '用户不存在' });
    }
    
    users.splice(userIndex, 1);
    
    // 删除相关匹配记录
    matches = matches.filter(m => m.user1Id !== userId && m.user2Id !== userId);
    
    res.json({ success: true, message: '用户删除成功' });
});

// 辅助函数

// 计算兼容性
function calculateCompatibility(user1, user2) {
    // 简单的兼容性计算算法
    let compatibility = 70; // 基础分数
    
    // MBTI兼容性
    const mbti1 = user1.mbti;
    const mbti2 = user2.mbti;
    
    // 相同维度加分
    for (let i = 0; i < 4; i++) {
        if (mbti1[i] === mbti2[i]) {
            compatibility += 5;
        }
    }
    
    // 互补性格加分
    if (isComplementary(mbti1, mbti2)) {
        compatibility += 10;
    }
    
    // 偏好匹配
    if (isPreferenceMatch(user1, user2)) {
        compatibility += 10;
    }
    
    return Math.min(compatibility, 99);
}

// 检查是否为互补性格
function isComplementary(mbti1, mbti2) {
    const complementaryPairs = [
        ['E', 'I'], ['I', 'E'],
        ['S', 'N'], ['N', 'S'],
        ['T', 'F'], ['F', 'T'],
        ['J', 'P'], ['P', 'J']
    ];
    
    let complementaryCount = 0;
    for (let i = 0; i < 4; i++) {
        for (const pair of complementaryPairs) {
            if (mbti1[i] === pair[0] && mbti2[i] === pair[1]) {
                complementaryCount++;
                break;
            }
        }
    }
    
    return complementaryCount >= 2;
}

// 检查偏好匹配
function isPreferenceMatch(user1, user2) {
    const pref1 = user1.friendPreference;
    const pref2 = user2.friendPreference;
    
    // 简单的偏好匹配逻辑
    if (pref1.includes('不限') || pref2.includes('不限')) {
        return true;
    }
    
    // 检查性别偏好
    const gender1Match = pref1.includes(user2.gender) || pref1.includes('不限');
    const gender2Match = pref2.includes(user1.gender) || pref2.includes('不限');
    
    return gender1Match && gender2Match;
}

// 生成匹配分析
function generateAnalysis(user1, user2) {
    const analyses = [
        '你们性格互补，能够相互学习和成长。',
        '你们有相似的价值观，能够建立深厚的友谊。',
        '你们的性格差异能够带来新的视角和体验。',
        '你们都是充满激情的人，能够相互激励。',
        '你们的理性与感性结合，能够做出更好的决策。'
    ];
    
    return analyses[Math.floor(Math.random() * analyses.length)];
}

// 保存数据到文件
async function saveDataToFile() {
    try {
        await fs.writeFile('data.json', JSON.stringify({ users, matches }, null, 2));
    } catch (error) {
        console.error('保存数据失败:', error);
    }
}

// 从文件加载数据
async function loadDataFromFile() {
    try {
        const data = await fs.readFile('data.json', 'utf8');
        const parsed = JSON.parse(data);
        users = parsed.users || [];
        matches = parsed.matches || [];
    } catch (error) {
        console.log('数据文件不存在，使用空数据');
    }
}

// 启动服务器
async function startServer() {
    await loadDataFromFile();
    
    app.listen(PORT, () => {
        console.log(`MBTI匹配系统服务器运行在 http://localhost:${PORT}`);
        console.log(`管理后台: http://localhost:${PORT}/admin.html`);
        console.log(`测试页面: http://localhost:${PORT}/index.html`);
    });
}

// 错误处理
process.on('uncaughtException', (error) => {
    console.error('未捕获的异常:', error);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('未处理的Promise拒绝:', reason);
});

// 启动服务器
startServer();
