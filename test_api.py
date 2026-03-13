#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
书签管理 API 测试脚本
用于验证新增的 API 接口功能
"""

import requests
import json
from datetime import datetime

BASE_URL = "http://127.0.0.1:4177"

def test_health():
    """测试健康检查接口"""
    print("=" * 50)
    print("测试：健康检查")
    response = requests.get(f"{BASE_URL}/api/health")
    print(f"状态码：{response.status_code}")
    print(f"响应：{response.json()}")
    print()

def test_get_bookmarks(auth=None):
    """获取书签列表"""
    print("=" * 50)
    print("测试：获取书签列表")
    headers = {}
    if auth:
        from requests.auth import HTTPBasicAuth
        headers = {'Authorization': 'Basic ' + requests.auth._basic_auth_str(auth[0], auth[1])}
    
    response = requests.get(f"{BASE_URL}/api/bookmarks", headers=headers)
    print(f"状态码：{response.status_code}")
    if response.status_code == 200:
        data = response.json()
        print(f"书签数量：{len(data.get('groups', []))} 个分组")
    else:
        print(f"响应：{response.text}")
    print()

def test_add_bookmark(auth, bookmark_data):
    """测试添加单个书签"""
    print("=" * 50)
    print("测试：添加单个书签")
    print(f"书签数据：{json.dumps(bookmark_data, ensure_ascii=False, indent=2)}")
    
    from requests.auth import HTTPBasicAuth
    response = requests.post(
        f"{BASE_URL}/api/bookmarks/add",
        json=bookmark_data,
        auth=HTTPBasicAuth(auth[0], auth[1])
    )
    
    print(f"状态码：{response.status_code}")
    if response.status_code == 200:
        result = response.json()
        print(f"操作结果：{result}")
    else:
        print(f"错误：{response.text}")
    print()

def test_batch_add_bookmarks(auth, bookmarks):
    """测试批量添加书签"""
    print("=" * 50)
    print("测试：批量添加书签")
    print(f"书签数量：{len(bookmarks)}")
    
    from requests.auth import HTTPBasicAuth
    response = requests.post(
        f"{BASE_URL}/api/bookmarks/batch-add",
        json={"bookmarks": bookmarks},
        auth=HTTPBasicAuth(auth[0], auth[1])
    )
    
    print(f"状态码：{response.status_code}")
    if response.status_code == 200:
        result = response.json()
        print(f"操作结果：新增 {result.get('added', 0)} 条，更新 {result.get('updated', 0)} 条")
    else:
        print(f"错误：{response.text}")
    print()

def test_delete_bookmarks(auth, urls):
    """测试批量删除书签"""
    print("=" * 50)
    print("测试：批量删除书签")
    print(f"删除 URL 数量：{len(urls)}")
    
    from requests.auth import HTTPBasicAuth
    response = requests.post(
        f"{BASE_URL}/api/bookmarks/delete",
        json={"urls": urls},
        auth=HTTPBasicAuth(auth[0], auth[1])
    )
    
    print(f"状态码：{response.status_code}")
    if response.status_code == 200:
        result = response.json()
        print(f"操作结果：更新了 {result.get('updated', 0)} 条记录")
    else:
        print(f"错误：{response.text}")
    print()

def main():
    """主测试函数"""
    # 配置鉴权信息（根据实际情况修改）
    AUTH = ("admin", "admin123")  # 用户名，密码
    
    # 1. 健康检查
    test_health()
    
    # 2. 获取书签列表（需要鉴权）
    test_get_bookmarks(AUTH)
    
    # 3. 添加单个书签
    single_bookmark = {
        "groupName": "测试分组",
        "title": "测试书签",
        "url": "https://www.example.com",
        "desc": "这是一个测试书签",
        "tags": ["测试", "示例"],
        "addedAt": datetime.now().isoformat()
    }
    test_add_bookmark(AUTH, single_bookmark)
    
    # 4. 批量添加书签
    batch_bookmarks = [
        {
            "groupName": "技术文章",
            "title": "Python 编程",
            "url": "https://www.python.org",
            "desc": "Python 官方网站",
            "tags": ["编程", "Python"],
            "addedAt": datetime.now().isoformat()
        },
        {
            "groupName": "技术文章",
            "title": "FastAPI 文档",
            "url": "https://fastapi.tiangolo.com",
            "desc": "FastAPI 官方文档",
            "tags": ["API", "FastAPI"],
            "addedAt": datetime.now().isoformat()
        }
    ]
    test_batch_add_bookmarks(AUTH, batch_bookmarks)
    
    # 5. 再次获取书签列表查看结果
    test_get_bookmarks(AUTH)
    
    # 6. 测试删除（谨慎使用，会实际删除数据）
    # test_delete_bookmarks(AUTH, ["https://www.example.com"])
    
    print("=" * 50)
    print("测试完成！")

if __name__ == "__main__":
    try:
        main()
    except requests.exceptions.ConnectionError as e:
        print(f"连接错误：无法连接到服务器 {BASE_URL}")
        print(f"请确保后端服务正在运行：python -m uvicorn api.main:app --host 127.0.0.1 --port 4177")
    except Exception as e:
        print(f"测试失败：{e}")
